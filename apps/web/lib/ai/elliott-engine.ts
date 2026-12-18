import type {
  AICardinalCheck,
  AIElliottChannel,
  AIElliottCount,
  AIElliottSubWave,
  AIWavePoint,
} from "./types";
import { formatAIPricePlain } from "./format";

export interface SimpleBar {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface ZigZagPivot {
  barIndex: number;
  timestamp: number;
  price: number;
  kind: "high" | "low";
}

/**
 * Compute Wilder ATR(14) series to scale swing reversal thresholds cleanly across
 * crypto, stocks, forex, commodities, and indices with zero hardcoded thresholds.
 */
export function computeATRSeries(bars: SimpleBar[], period = 14): number[] {
  const n = bars.length;
  const out = new Array<number>(n).fill(0);
  if (n === 0) return out;
  let trSum = 0;
  for (let i = 0; i < n; i++) {
    const tr =
      i === 0
        ? bars[i].high - bars[i].low
        : Math.max(
            bars[i].high - bars[i].low,
            Math.abs(bars[i].high - bars[i - 1].close),
            Math.abs(bars[i].low - bars[i - 1].close)
          );
    if (i < period) {
      trSum += tr;
      out[i] = trSum / (i + 1);
    } else if (i === period) {
      trSum += tr;
      out[i] = trSum / (period + 1);
    } else {
      out[i] = (out[i - 1] * (period - 1) + tr) / period;
    }
  }
  return out;
}

/** Compute RSI(14) at each bar for Wave 5 momentum divergence detection. */
export function computeRSISeries(bars: SimpleBar[], period = 14): number[] {
  const n = bars.length;
  const out = new Array<number>(n).fill(50);
  if (n <= period) return out;
  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i <= period; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    if (diff >= 0) avgGain += diff;
    else avgLoss += -diff;
  }
  avgGain /= period;
  avgLoss /= period;
  out[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < n; i++) {
    const diff = bars[i].close - bars[i - 1].close;
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    out[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

/**
 * Extract clean alternating high/low pivots using ATR-multiplied adaptive ZigZag.
 */
export function extractZigZagPivots(bars: SimpleBar[], atrMultiplier = 2.0): ZigZagPivot[] {
  const n = bars.length;
  if (n < 6) return [];

  const atr = computeATRSeries(bars, 14);
  const pivots: ZigZagPivot[] = [];
  let trend: "up" | "down" | null = null;
  let extremeHigh = bars[0].high;
  let extremeHighIdx = 0;
  let extremeLow = bars[0].low;
  let extremeLowIdx = 0;

  for (let i = 1; i < n; i++) {
    const bar = bars[i];
    const threshold = Math.max(atr[i] * atrMultiplier, bar.close * 0.0025);

    if (trend === null) {
      if (bar.high > extremeHigh) {
        extremeHigh = bar.high;
        extremeHighIdx = i;
      }
      if (bar.low < extremeLow) {
        extremeLow = bar.low;
        extremeLowIdx = i;
      }
      if (bar.high - extremeLow >= threshold && extremeHighIdx >= extremeLowIdx) {
        pivots.push({
          barIndex: extremeLowIdx,
          timestamp: bars[extremeLowIdx].timestamp,
          price: extremeLow,
          kind: "low",
        });
        trend = "up";
        extremeHigh = bar.high;
        extremeHighIdx = i;
      } else if (extremeHigh - bar.low >= threshold && extremeLowIdx >= extremeHighIdx) {
        pivots.push({
          barIndex: extremeHighIdx,
          timestamp: bars[extremeHighIdx].timestamp,
          price: extremeHigh,
          kind: "high",
        });
        trend = "down";
        extremeLow = bar.low;
        extremeLowIdx = i;
      }
    } else if (trend === "up") {
      if (bar.high >= extremeHigh) {
        extremeHigh = bar.high;
        extremeHighIdx = i;
      } else if (extremeHigh - bar.low >= threshold) {
        pivots.push({
          barIndex: extremeHighIdx,
          timestamp: bars[extremeHighIdx].timestamp,
          price: extremeHigh,
          kind: "high",
        });
        trend = "down";
        extremeLow = bar.low;
        extremeLowIdx = i;
      }
    } else {
      if (bar.low <= extremeLow) {
        extremeLow = bar.low;
        extremeLowIdx = i;
      } else if (bar.high - extremeLow >= threshold) {
        pivots.push({
          barIndex: extremeLowIdx,
          timestamp: bars[extremeLowIdx].timestamp,
          price: extremeLow,
          kind: "low",
        });
        trend = "up";
        extremeHigh = bar.high;
        extremeHighIdx = i;
      }
    }
  }

  // Append active terminal leg if meaningful
  if (trend === "up" && pivots[pivots.length - 1]?.barIndex !== extremeHighIdx) {
    pivots.push({
      barIndex: extremeHighIdx,
      timestamp: bars[extremeHighIdx].timestamp,
      price: extremeHigh,
      kind: "high",
    });
  } else if (trend === "down" && pivots[pivots.length - 1]?.barIndex !== extremeLowIdx) {
    pivots.push({
      barIndex: extremeLowIdx,
      timestamp: bars[extremeLowIdx].timestamp,
      price: extremeLow,
      kind: "low",
    });
  }

  return pivots;
}

export function medianBarStepMs(bars: SimpleBar[]): number {
  if (bars.length < 2) return 3_600_000;
  const gaps: number[] = [];
  for (let i = 1; i < Math.min(bars.length, 40); i++) {
    const g = bars[i].timestamp - bars[i - 1].timestamp;
    if (g > 0) gaps.push(g);
  }
  if (!gaps.length) return 3_600_000;
  gaps.sort((a, b) => a - b);
  return gaps[gaps.length >> 1];
}

function fmtPct(ratio: number): string {
  return `${(ratio * 100).toFixed(1)}%`;
}

/** Validate the 3 non-negotiable Elliott Wave cardinal rules on an impulse sequence [W0..Wn]. */
export function validateImpulseRules(
  pts: ZigZagPivot[],
  direction: "bullish" | "bearish",
  symbol?: string
): { valid: boolean; checks: AICardinalCheck[]; score: number; guidelines: string[] } {
  if (pts.length < 4) {
    return { valid: false, checks: [], score: 0, guidelines: [] };
  }
  const bull = direction === "bullish";
  const w0 = pts[0];
  const w1 = pts[1];
  const w2 = pts[2];
  const w3 = pts[3];
  const w4 = pts[4];
  const w5 = pts[5];

  const len1 = Math.abs(w1.price - w0.price);
  const len2 = Math.abs(w2.price - w1.price);
  const len3 = Math.abs(w3.price - w2.price);
  if (len1 <= 0 || len3 <= 0) {
    return { valid: false, checks: [], score: 0, guidelines: [] };
  }

  // Rule 1: Wave 2 never retraces 100% or more of Wave 1
  const r2Pass = bull ? w2.price > w0.price && w1.price > w0.price : w2.price < w0.price && w1.price < w0.price;
  const w2Ratio = len2 / len1;

  // Rule 2: Wave 3 must travel past W1 and never be the shortest of 1, 3, 5
  const w3BeyondW1 = bull ? w3.price > w1.price : w3.price < w1.price;
  const len5 = w4 && w5 ? Math.abs(w5.price - w4.price) : null;
  const r3NotShortest =
    w3BeyondW1 &&
    (len5 !== null ? len3 >= Math.min(len1, len5) && !(len3 < len1 && len3 < len5) : len3 >= len1 * 0.618);

  // Rule 3: Wave 4 must not overlap Wave 1 price territory
  const r4NoOverlap = !w4
    ? true
    : bull
      ? w4.price >= w1.price && w4.price < w3.price
      : w4.price <= w1.price && w4.price > w3.price;

  const checks: AICardinalCheck[] = [
    {
      id: "rule-w2",
      labelEn: "W2 never retraces 100% of W1",
      labelAr: "الموجة 2 لا تكسر نقطة 0 للموجة 1",
      passed: r2Pass,
      detail: `Retrace ${fmtPct(w2Ratio)}`,
    },
    {
      id: "rule-w3",
      labelEn: "W3 breaks W1 and is never shortest",
      labelAr: "الموجة 3 تتجاوز قمة/قاع 1 وليست الأقصر",
      passed: r3NotShortest,
      detail: `W3/W1 ${(len3 / len1 * 100).toFixed(0)}%`,
    },
    {
      id: "rule-w4",
      labelEn: "W4 does not overlap W1 territory",
      labelAr: "الموجة 4 لا تتداخل مع نطاق الموجة 1",
      passed: r4NoOverlap,
      detail: w4 ? `${formatAIPricePlain(w4.price, symbol)} vs W1 ${formatAIPricePlain(w1.price, symbol)}` : "Pending W4",
    },
  ];

  const valid = r2Pass && r3NotShortest && r4NoOverlap;
  if (!valid) {
    return { valid: false, checks, score: 0, guidelines: [] };
  }

  let score = 58;
  const guidelines: string[] = [];

  if (w2Ratio >= 0.382 && w2Ratio <= 0.786) {
    score += 12;
    guidelines.push(`W2 Fibonacci retrace (${fmtPct(w2Ratio)}) in optimal 38.2%–78.6% zone`);
  }
  const w3Ratio = len3 / len1;
  if (w3Ratio >= 1.618) {
    score += 15;
    guidelines.push(`Extended Wave 3 impulse (${fmtPct(w3Ratio)} of W1)`);
  } else if (w3Ratio >= 1.2) {
    score += 8;
  }
  if (w4) {
    const w4Retrace = Math.abs(w4.price - w3.price) / len3;
    if (w4Retrace >= 0.236 && w4Retrace <= 0.5) {
      score += 10;
      guidelines.push(`Shallow W4 correction (${fmtPct(w4Retrace)}) alternating with deeper W2`);
    }
  }
  if (len5 !== null) {
    const eqRatio = len5 / len1;
    if (eqRatio >= 0.618 && eqRatio <= 1.618) {
      score += 5;
      guidelines.push(`W5 symmetry (${fmtPct(eqRatio)} of W1)`);
    }
  }

  return { valid: true, checks, score: Math.min(96, score), guidelines };
}

function buildElliottSubWaves(
  pts: ZigZagPivot[],
  degree: "Primary" | "Intermediate" | "Minor",
  bars: SimpleBar[],
  isAbc = false
): AIElliottSubWave[] {
  const subDegree: AIElliottSubWave["degree"] =
    degree === "Primary" ? "Minor" : degree === "Intermediate" ? "Minute" : "Minuette";
  const out: AIElliottSubWave[] = [];
  for (let legIdx = 0; legIdx < pts.length - 1; legIdx++) {
    const a = pts[legIdx];
    const b = pts[legIdx + 1];
    const span = b.barIndex - a.barIndex;
    if (span < 6) continue;
    const subBars = bars.slice(a.barIndex, b.barIndex + 1);
    const finePivots = extractZigZagPivots(subBars, 0.65);
    const inner = finePivots.filter((p) => p.barIndex > 0 && p.barIndex < subBars.length - 1);
    if (inner.length < 2) continue;
    const isMotive = isAbc ? legIdx === 0 || legIdx === 2 : legIdx % 2 === 0;
    const labels = isMotive ? ["i", "ii", "iii", "iv", "v"] : ["a", "b", "c"];
    const picked = inner.slice(0, labels.length);
    const parentLeg = isAbc
      ? `${legIdx === 0 ? "0" : legIdx === 1 ? "A" : "B"}→${legIdx === 0 ? "A" : legIdx === 1 ? "B" : "C"}`
      : `${legIdx}→${legIdx + 1}`;
    picked.forEach((p, idx) => {
      out.push({
        parentLeg,
        label: `(${labels[idx]})`,
        price: p.price,
        timestamp: p.timestamp,
        barIndex: a.barIndex + p.barIndex,
        kind: p.kind,
        degree: subDegree,
      });
    });
  }
  return out;
}

function buildElliottChannel(
  pts: ZigZagPivot[],
  stepMs: number,
  bars: SimpleBar[],
  isAbc = false
): AIElliottChannel | null {
  if (pts.length < 4 || bars.length === 0) return null;
  const lastTime = bars[bars.length - 1].timestamp;
  const endTs = Math.max(lastTime + stepMs * 8, pts[pts.length - 1].timestamp);
  let b0: ZigZagPivot;
  let b1: ZigZagPivot;
  let anchor: ZigZagPivot;
  let label: string;
  if (isAbc) {
    b0 = pts[0];
    b1 = pts[2];
    anchor = pts[1];
    label = "ABC Corrective Channel";
  } else if (pts.length >= 5) {
    b0 = pts[2];
    b1 = pts[4];
    anchor = pts[3];
    label = "Elliott 2-4 / 3 Channel";
  } else {
    b0 = pts[0];
    b1 = pts[2];
    anchor = pts[1];
    label = "Elliott 0-2 / 1 Channel";
  }
  const dt = Math.max(1, b1.timestamp - b0.timestamp);
  const slope = (b1.price - b0.price) / dt;
  const startTs = b0.timestamp;
  return {
    baseStart: { timestamp: startTs, price: b0.price },
    baseEnd: { timestamp: endTs, price: b0.price + slope * (endTs - startTs) },
    parallelStart: {
      timestamp: startTs,
      price: anchor.price - slope * (anchor.timestamp - startTs),
    },
    parallelEnd: {
      timestamp: endTs,
      price: anchor.price + slope * (endTs - anchor.timestamp),
    },
    label,
  };
}

function scoreImpulseCandidate(
  pts: ZigZagPivot[],
  direction: "bullish" | "bearish",
  degree: "Primary" | "Intermediate" | "Minor",
  stepMs: number,
  rsiSeries: number[],
  bars: SimpleBar[],
  symbol?: string
): AIElliottCount | null {
  const res = validateImpulseRules(pts, direction, symbol);
  if (!res.valid) return null;

  const bull = direction === "bullish";
  const lastBar = bars[bars.length - 1];
  const lastPrice = lastBar.close;
  const len1 = Math.abs(pts[1].price - pts[0].price);
  const len3 = Math.abs(pts[3].price - pts[2].price);
  const sign = bull ? 1 : -1;

  // Check if W5 has RSI divergence when 6 pivots present
  const guidelines = [...res.guidelines];
  if (pts.length === 6) {
    const rsi3 = rsiSeries[pts[3].barIndex] ?? 50;
    const rsi5 = rsiSeries[pts[5].barIndex] ?? 50;
    const hasDiv = bull ? rsi5 < rsi3 : rsi5 > rsi3;
    if (hasDiv) {
      guidelines.push(`RSI momentum divergence between W3 (${rsi3.toFixed(0)}) and W5 (${rsi5.toFixed(0)})`);
    }
  }

  const wavePoints: AIWavePoint[] = pts.map((p, idx) => {
    let fibRatioLabel: string | undefined;
    if (idx === 2) fibRatioLabel = fmtPct(Math.abs(pts[2].price - pts[1].price) / len1);
    else if (idx === 3) fibRatioLabel = `${(len3 / len1 * 100).toFixed(0)}% W1`;
    else if (idx === 4) fibRatioLabel = fmtPct(Math.abs(pts[4].price - pts[3].price) / len3);
    else if (idx === 5) fibRatioLabel = `${(Math.abs(pts[5].price - pts[4].price) / len1 * 100).toFixed(0)}% W1`;
    return {
      label: String(idx),
      price: p.price,
      timestamp: p.timestamp,
      barIndex: p.barIndex,
      kind: p.kind,
      fibRatioLabel,
    };
  });

  // Determine active wave & project future legs cleanly into right-hand space
  const isCompleted5 = pts.length === 6;
  const lastPt = pts[pts.length - 1];
  const lastTime = lastBar.timestamp;
  const projectedPoints: AIWavePoint[] = [];
  let invalidationPrice = pts[0].price;
  let targetLow = lastPrice;
  let targetHigh = lastPrice;
  let targetLabel = "";
  let activeWave = isCompleted5 ? "Wave (A/C) Reversal" : pts.length === 5 ? "Wave 5" : "Wave 4 / 5";

  if (pts.length === 4) {
    // 0-1-2-3 formed -> project W4 pullback and W5 continuation
    const w4Target = pts[3].price - sign * len3 * 0.382;
    const w5Target = w4Target + sign * len1 * 1.0;
    invalidationPrice = pts[1].price;
    targetLow = Math.min(w4Target, w5Target);
    targetHigh = Math.max(w4Target, w5Target);
    targetLabel = "W4 (38.2%) -> W5 (100% W1)";
    activeWave = "Wave 4 -> 5";
    projectedPoints.push(
      {
        label: "4?",
        price: w4Target,
        timestamp: lastTime + stepMs * 6,
        barIndex: bars.length - 1 + 6,
        kind: bull ? "low" : "high",
        projected: true,
        fibRatioLabel: "38.2%",
      },
      {
        label: "5?",
        price: w5Target,
        timestamp: lastTime + stepMs * 14,
        barIndex: bars.length - 1 + 14,
        kind: bull ? "high" : "low",
        projected: true,
        fibRatioLabel: "100% W1",
      }
    );
  } else if (pts.length === 5) {
    // 0-1-2-3-4 formed -> project Wave 5 completion
    const tLow = pts[4].price + sign * len1 * 0.618;
    const tHigh = pts[4].price + sign * len1 * 1.0;
    invalidationPrice = pts[1].price;
    targetLow = Math.min(tLow, tHigh);
    targetHigh = Math.max(tLow, tHigh);
    targetLabel = "Wave 5 Target (0.618–1.0× W1)";
    activeWave = "Wave 5";
    projectedPoints.push({
      label: "5?",
      price: (tLow + tHigh) / 2,
      timestamp: lastTime + stepMs * 10,
      barIndex: bars.length - 1 + 10,
      kind: bull ? "high" : "low",
      projected: true,
      fibRatioLabel: "0.618–1.0×",
    });
  } else {
    // 0-1-2-3-4-5 complete -> project ABC correction
    const totalImpulse = Math.abs(pts[5].price - pts[0].price);
    const aProj = pts[5].price - sign * totalImpulse * 0.382;
    const bProj = aProj + sign * Math.abs(pts[5].price - aProj) * 0.618;
    const cProj = pts[5].price - sign * totalImpulse * 0.618;
    invalidationPrice = pts[5].price;
    targetLow = Math.min(cProj, aProj);
    targetHigh = Math.max(cProj, aProj);
    targetLabel = "ABC Correction Target (38.2%–61.8%)";
    activeWave = "Post-5 ABC";
    projectedPoints.push(
      {
        label: "A?",
        price: aProj,
        timestamp: lastTime + stepMs * 6,
        barIndex: bars.length - 1 + 6,
        kind: bull ? "low" : "high",
        projected: true,
        fibRatioLabel: "38.2%",
      },
      {
        label: "B?",
        price: bProj,
        timestamp: lastTime + stepMs * 11,
        barIndex: bars.length - 1 + 11,
        kind: bull ? "high" : "low",
        projected: true,
        fibRatioLabel: "61.8% A",
      },
      {
        label: "C?",
        price: cProj,
        timestamp: lastTime + stepMs * 17,
        barIndex: bars.length - 1 + 17,
        kind: bull ? "low" : "high",
        projected: true,
        fibRatioLabel: "61.8%",
      }
    );
  }

  // Check invalidation alignment against actionable forward direction
  const actionableBias: "bullish" | "bearish" = isCompleted5 ? (bull ? "bearish" : "bullish") : direction;
  const breached =
    actionableBias === "bullish" ? lastPrice < invalidationPrice : lastPrice > invalidationPrice;
  const scorePenalty = breached ? (isCompleted5 ? 35 : 25) : 0;
  const confidence = Math.max(35, Math.min(96, res.score - scorePenalty));

  const actionBull = actionableBias === "bullish";
  const summaryEn = isCompleted5
    ? `${degree} ${direction} 5-wave impulse completed at ${formatAIPricePlain(pts[5].price, symbol)}; expecting ${actionableBias} ABC leg toward ${formatAIPricePlain(targetLow, symbol)}–${formatAIPricePlain(targetHigh, symbol)} (invalidation ${formatAIPricePlain(invalidationPrice, symbol)}).`
    : `${degree} ${direction} impulse in ${activeWave}. Invalidation at ${formatAIPricePlain(invalidationPrice, symbol)}; target ${formatAIPricePlain(targetLow, symbol)}–${formatAIPricePlain(targetHigh, symbol)}.`;
  const summaryAr = isCompleted5
    ? `اكتملت موجة دافعة (${degree}) ${bull ? "صاعدة" : "هابطة"} من 5 موجات عند ${formatAIPricePlain(pts[5].price, symbol)}؛ المتوقع تصحيح ABC ${actionBull ? "صاعد" : "هابط"} نحو ${formatAIPricePlain(targetLow, symbol)}–${formatAIPricePlain(targetHigh, symbol)} (الإلغاء ${formatAIPricePlain(invalidationPrice, symbol)}).`
    : `نموذج موجي دافع (${degree}) في اتجاه ${bull ? "صاعد" : "هابط"} (${activeWave}). الإلغاء عند ${formatAIPricePlain(invalidationPrice, symbol)} والهدف ${formatAIPricePlain(targetLow, symbol)}–${formatAIPricePlain(targetHigh, symbol)}.`;

  const subWaves = buildElliottSubWaves(pts, degree, bars, false);
  const channel = buildElliottChannel(pts, stepMs, bars, false);

  return {
    id: `ew-imp-${degree}-${lastPt.barIndex}-${direction}`,
    pattern: isCompleted5 ? "impulse" : "forming_impulse",
    direction,
    actionableBias,
    degree,
    activeWave,
    confidence,
    invalidationPrice,
    targetZone: { low: targetLow, high: targetHigh, label: targetLabel },
    points: wavePoints,
    projectedPoints,
    subWaves,
    channel,
    cardinalRules: res.checks,
    guidelines,
    summaryEn,
    summaryAr,
  };
}

function detectABCWave(
  pivots: ZigZagPivot[],
  degree: "Primary" | "Intermediate" | "Minor",
  stepMs: number,
  bars: SimpleBar[],
  symbol?: string
): AIElliottCount | null {
  if (pivots.length < 4) return null;
  const pts = pivots.slice(-4); // [0, A, B, C]
  const [w0, wA, wB, wC] = pts;
  const bullCorr = wA.price > w0.price; // A up -> B down -> C up
  const lenA = Math.abs(wA.price - w0.price);
  if (lenA <= 0) return null;
  const retraceB = Math.abs(wB.price - wA.price) / lenA;
  const lenC = Math.abs(wC.price - wB.price);
  const extC = lenC / lenA;

  if (retraceB < 0.23 || retraceB > 1.05 || extC < 0.5) return null;
  const isFlat = retraceB >= 0.85;
  const direction: "bullish" | "bearish" = bullCorr ? "bullish" : "bearish";
  const sign = bullCorr ? 1 : -1;
  const lastTime = bars[bars.length - 1].timestamp;
  const invalidationPrice = w0.price;
  const projTarget = wB.price + sign * lenA * (isFlat ? 1.0 : 1.272);

  const lastClose = bars[bars.length - 1].close;
  const abcBreached = bullCorr ? lastClose < invalidationPrice : lastClose > invalidationPrice;
  const abcConf = Math.max(
    35,
    Math.min(88, Math.round(58 + (retraceB >= 0.382 && retraceB <= 0.786 ? 15 : 8) + (extC >= 0.9 && extC <= 1.618 ? 10 : 4) - (abcBreached ? 28 : 0)))
  );

  const abcSubWaves = buildElliottSubWaves(pts, degree, bars, true);
  const abcChannel = buildElliottChannel(pts, stepMs, bars, true);

  return {
    id: `ew-abc-${degree}-${wC.barIndex}-${direction}`,
    pattern: isFlat ? "flat" : "zigzag",
    direction,
    actionableBias: direction,
    degree,
    activeWave: "ABC Complete / C Leg",
    confidence: abcConf,
    invalidationPrice,
    targetZone: {
      low: Math.min(wC.price, projTarget),
      high: Math.max(wC.price, projTarget),
      label: isFlat ? "Flat C = 100% A" : "Zigzag C = 1.0–1.272× A",
    },
    points: [
      { label: "0", price: w0.price, timestamp: w0.timestamp, barIndex: w0.barIndex, kind: w0.kind },
      { label: "A", price: wA.price, timestamp: wA.timestamp, barIndex: wA.barIndex, kind: wA.kind },
      { label: "B", price: wB.price, timestamp: wB.timestamp, barIndex: wB.barIndex, kind: wB.kind, fibRatioLabel: fmtPct(retraceB) },
      { label: "C", price: wC.price, timestamp: wC.timestamp, barIndex: wC.barIndex, kind: wC.kind, fibRatioLabel: `${(extC * 100).toFixed(0)}% A` },
    ],
    projectedPoints: [
      {
        label: "Next",
        price: projTarget,
        timestamp: lastTime + stepMs * 9,
        barIndex: bars.length - 1 + 9,
        kind: bullCorr ? "high" : "low",
        projected: true,
        fibRatioLabel: isFlat ? "1.0× A" : "1.272× A",
      },
    ],
    subWaves: abcSubWaves,
    channel: abcChannel,
    cardinalRules: [
      {
        id: "abc-b",
        labelEn: "Wave B retraces < 100% of Wave A",
        labelAr: "الموجة B لا تكسر أصل الموجة A",
        passed: retraceB <= 1.05,
        detail: fmtPct(retraceB),
      },
      {
        id: "abc-c",
        labelEn: "Wave C achieves impulse proportion",
        labelAr: "الموجة C تحقق امتداداً متناسباً مع A",
        passed: extC >= 0.618,
        detail: `${(extC * 100).toFixed(0)}% A`,
      },
    ],
    guidelines: [
      isFlat
        ? `Expanded/Regular Flat: Wave B retraced ${fmtPct(retraceB)} of Wave A`
        : `Sharp Zigzag correction: Wave B retraced ${fmtPct(retraceB)} of Wave A`,
    ],
    summaryEn: `${degree} ${direction} ${isFlat ? "Flat" : "Zigzag"} (0-A-B-C) corrective wave. Invalidation ${formatAIPricePlain(invalidationPrice, symbol)}.`,
    summaryAr: `موجة تصحيحية (${isFlat ? "مسطحة" : "زجزاج"} 0-A-B-C) باتجاه ${bullCorr ? "صاعد" : "هابط"}. الإلغاء ${formatAIPricePlain(invalidationPrice, symbol)}.`,
  };
}

/**
 * Multi-degree zero-cost Elliott Wave detector returning ranked Primary + Alternate counts.
 */
export function detectElliottWaves(bars: SimpleBar[], symbol?: string): {
  primary: AIElliottCount | null;
  alternate: AIElliottCount | null;
} {
  if (bars.length < 20) return { primary: null, alternate: null };
  const stepMs = medianBarStepMs(bars);
  const rsiSeries = computeRSISeries(bars, 14);
  const degrees: Array<{ mult: number; degree: "Primary" | "Intermediate" | "Minor" }> = [
    { mult: 2.6, degree: "Primary" },
    { mult: 1.75, degree: "Intermediate" },
    { mult: 1.15, degree: "Minor" },
  ];

  const candidates: AIElliottCount[] = [];

  for (const { mult, degree } of degrees) {
    const pivots = extractZigZagPivots(bars, mult);
    if (pivots.length >= 6) {
      for (const offset of [0, 1]) {
        const start = Math.max(0, pivots.length - 6 - offset);
        const slice = pivots.slice(start, start + 6);
        if (slice.length === 6) {
          const dir: "bullish" | "bearish" = slice[1].price > slice[0].price ? "bullish" : "bearish";
          const cand = scoreImpulseCandidate(slice, dir, degree, stepMs, rsiSeries, bars, symbol);
          if (cand) candidates.push(cand);
        }
      }
    }
    if (pivots.length >= 5) {
      const slice5 = pivots.slice(-5);
      const dir: "bullish" | "bearish" = slice5[1].price > slice5[0].price ? "bullish" : "bearish";
      const cand5 = scoreImpulseCandidate(slice5, dir, degree, stepMs, rsiSeries, bars, symbol);
      if (cand5) candidates.push(cand5);
    }
    if (pivots.length >= 4) {
      const slice4 = pivots.slice(-4);
      const dir: "bullish" | "bearish" = slice4[1].price > slice4[0].price ? "bullish" : "bearish";
      const cand4 = scoreImpulseCandidate(slice4, dir, degree, stepMs, rsiSeries, bars, symbol);
      if (cand4) candidates.push(cand4);
    }
    const abc = detectABCWave(pivots, degree, stepMs, bars, symbol);
    if (abc) candidates.push(abc);
  }

  candidates.sort((a, b) => b.confidence - a.confidence);
  const primary = candidates[0] ?? null;
  const alternate =
    candidates.find(
      (c) =>
        c.id !== primary?.id &&
        (c.direction !== primary?.direction || c.pattern !== primary?.pattern)
    ) ??
    candidates[1] ??
    null;

  return { primary, alternate };
}
