import { detectCandlePatterns, type DetectedCandlePattern } from "@/lib/candle-patterns";
import {
  computeATRSeries,
  computeRSISeries,
  extractZigZagPivots,
  medianBarStepMs,
  type SimpleBar,
  type ZigZagPivot,
} from "./elliott-engine";
import { formatAIPricePlain } from "./format";
import type {
  AIHarmonicConfirmation,
  AIHarmonicPattern,
  AIHarmonicPoint,
  AIHarmonicRatio,
  HarmonicPatternName,
} from "./types";

export interface HarmonicDetectionOptions {
  /** Extra ratio tolerance margin added around each pattern's min/max Fib bounds (default 0.06). */
  tolerance?: number;
  /** ATR multipliers for multi-sensitivity ZigZag pivot extraction (default [2.4, 1.75, 1.25, 0.85]). */
  sensitivities?: number[];
  /** Whether to emit forming (emerging) X-A-B-C patterns before point D completes (default true). */
  includeForming?: boolean;
}

export interface HarmonicDetectionResult {
  primary: AIHarmonicPattern | null;
  alternate: AIHarmonicPattern | null;
  patterns: AIHarmonicPattern[];
}

type RatioSpec = [min: number, max: number, ideal: number];

interface XABCDPatternSpec {
  name: HarmonicPatternName;
  nameAr: string;
  kind: "xabcd";
  abXa: RatioSpec;
  bcAb: RatioSpec;
  cdBc?: RatioSpec;
  adXa?: RatioSpec;
  xcXa?: RatioSpec;
  cdXc?: RatioSpec;
  cBeyondA: boolean;
  bBeyondX: boolean;
  dBeyondX: "never" | "must" | "optional";
  invalidationMode: "beyondX" | "beyondPRZ";
}

export const HARMONIC_XABCD_SPECS: XABCDPatternSpec[] = [
  {
    name: "Gartley",
    nameAr: "جارتلي",
    kind: "xabcd",
    abXa: [0.55, 0.68, 0.618],
    bcAb: [0.382, 0.886, 0.618],
    cdBc: [1.13, 1.618, 1.382],
    adXa: [0.74, 0.84, 0.786],
    cBeyondA: false,
    bBeyondX: false,
    dBeyondX: "never",
    invalidationMode: "beyondX",
  },
  {
    name: "Bat",
    nameAr: "بات",
    kind: "xabcd",
    abXa: [0.36, 0.54, 0.44],
    bcAb: [0.382, 0.886, 0.618],
    cdBc: [1.618, 2.618, 2.0],
    adXa: [0.84, 0.94, 0.886],
    cBeyondA: false,
    bBeyondX: false,
    dBeyondX: "never",
    invalidationMode: "beyondX",
  },
  {
    name: "Alt Bat",
    nameAr: "بات البديل",
    kind: "xabcd",
    abXa: [0.32, 0.43, 0.382],
    bcAb: [0.382, 0.886, 0.618],
    cdBc: [2.0, 3.618, 2.618],
    adXa: [1.05, 1.2, 1.13],
    cBeyondA: false,
    bBeyondX: false,
    dBeyondX: "must",
    invalidationMode: "beyondPRZ",
  },
  {
    name: "Butterfly",
    nameAr: "الفراشة",
    kind: "xabcd",
    abXa: [0.73, 0.84, 0.786],
    bcAb: [0.382, 0.886, 0.618],
    cdBc: [1.618, 2.618, 2.0],
    adXa: [1.22, 1.48, 1.272],
    cBeyondA: false,
    bBeyondX: false,
    dBeyondX: "must",
    invalidationMode: "beyondPRZ",
  },
  {
    name: "Crab",
    nameAr: "السلطعون",
    kind: "xabcd",
    abXa: [0.382, 0.618, 0.5],
    bcAb: [0.382, 0.886, 0.618],
    cdBc: [2.24, 3.618, 2.618],
    adXa: [1.54, 1.72, 1.618],
    cBeyondA: false,
    bBeyondX: false,
    dBeyondX: "must",
    invalidationMode: "beyondPRZ",
  },
  {
    name: "Deep Crab",
    nameAr: "السلطعون العميق",
    kind: "xabcd",
    abXa: [0.84, 0.95, 0.886],
    bcAb: [0.382, 0.886, 0.618],
    cdBc: [2.0, 3.618, 2.618],
    adXa: [1.54, 1.72, 1.618],
    cBeyondA: false,
    bBeyondX: false,
    dBeyondX: "must",
    invalidationMode: "beyondPRZ",
  },
  {
    name: "Cypher",
    nameAr: "سايفر",
    kind: "xabcd",
    abXa: [0.382, 0.618, 0.5],
    bcAb: [1.13, 1.75, 1.414],
    xcXa: [1.22, 1.46, 1.272],
    cdXc: [0.74, 0.84, 0.786],
    cBeyondA: true,
    bBeyondX: false,
    dBeyondX: "never",
    invalidationMode: "beyondX",
  },
  {
    name: "Shark",
    nameAr: "القرش",
    kind: "xabcd",
    abXa: [0.35, 0.65, 0.5],
    bcAb: [1.1, 1.66, 1.382],
    cdBc: [1.58, 2.28, 1.902],
    adXa: [0.85, 1.15, 1.0],
    cBeyondA: true,
    bBeyondX: false,
    dBeyondX: "optional",
    invalidationMode: "beyondPRZ",
  },
  {
    name: "5-0",
    nameAr: "5-0",
    kind: "xabcd",
    abXa: [1.1, 1.65, 1.382],
    bcAb: [1.58, 2.28, 1.902],
    cdBc: [0.45, 0.56, 0.5],
    cBeyondA: true,
    bBeyondX: true,
    dBeyondX: "never",
    invalidationMode: "beyondPRZ",
  },
];

function computeEMASeries(values: number[], period: number): number[] {
  const n = values.length;
  const out = new Array<number>(n).fill(0);
  if (n === 0) return out;
  const k = 2 / (period + 1);
  let ema = values[0];
  out[0] = ema;
  for (let i = 1; i < n; i++) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

/** Compute standard MACD (12, 26, 9) series locally for divergence confirmation at point D. */
export function computeMACDSeries(
  bars: SimpleBar[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): { macd: number[]; signal: number[]; histogram: number[] } {
  const closes = bars.map((b) => b.close);
  if (closes.length === 0) return { macd: [], signal: [], histogram: [] };
  const emaFast = computeEMASeries(closes, fast);
  const emaSlow = computeEMASeries(closes, slow);
  const macd = closes.map((_, i) => emaFast[i] - emaSlow[i]);
  const signal = computeEMASeries(macd, signalPeriod);
  const histogram = macd.map((m, i) => m - signal[i]);
  return { macd, signal, histogram };
}

function scoreRatio(leg: string, actual: number, spec: RatioSpec, tolerance: number): AIHarmonicRatio {
  const [min, max, ideal] = spec;
  const effMin = Math.max(0.05, min - tolerance);
  const effMax = max + tolerance;
  const passed = Number.isFinite(actual) && actual >= effMin && actual <= effMax;
  if (!passed) {
    return {
      leg,
      actual: Number(actual.toFixed(3)),
      ideal,
      min,
      max,
      passed: false,
      accuracy: 0,
    };
  }
  let accuracy: number;
  if (actual >= min && actual <= max) {
    const halfSpan = Math.max(0.02, Math.max(ideal - min, max - ideal));
    const dist = Math.abs(actual - ideal);
    accuracy = Math.round(Math.max(76, Math.min(100, 100 - (dist / halfSpan) * 22)));
  } else {
    const edgeDist = actual < min ? min - actual : actual - max;
    const t = Math.min(1, edgeDist / Math.max(0.01, tolerance));
    accuracy = Math.round(75 - t * 23);
  }
  return {
    leg,
    actual: Number(actual.toFixed(3)),
    ideal,
    min,
    max,
    passed: true,
    accuracy,
  };
}

function localExtremumIndex(series: number[], center: number, radius = 2, mode: "min" | "max" = "min"): number {
  const start = Math.max(0, center - radius);
  const end = Math.min(series.length - 1, center + radius);
  let best = Math.max(0, Math.min(series.length - 1, center));
  for (let i = start; i <= end; i++) {
    if (mode === "min" ? series[i] < series[best] : series[i] > series[best]) {
      best = i;
    }
  }
  return best;
}

function evaluateConfirmations(
  bars: SimpleBar[],
  direction: "bullish" | "bearish",
  refIndex: number,
  dIndex: number,
  rsi: number[],
  macdData: { macd: number[]; histogram: number[] },
  candles: Array<DetectedCandlePattern | null>,
  isForming: boolean
): AIHarmonicConfirmation {
  const bull = direction === "bullish";
  const clampedRef = Math.max(0, Math.min(bars.length - 1, refIndex));
  const clampedD = Math.max(0, Math.min(bars.length - 1, dIndex));

  const rsiRefIdx = localExtremumIndex(rsi, clampedRef, 2, bull ? "min" : "max");
  const rsiDIdx = localExtremumIndex(rsi, clampedD, 2, bull ? "min" : "max");
  const rsiRef = rsi[rsiRefIdx] ?? 50;
  const rsiD = rsi[rsiDIdx] ?? 50;

  const priceRef = bull ? bars[clampedRef].low : bars[clampedRef].high;
  const priceD = bull ? bars[clampedD].low : bars[clampedD].high;

  const rsiDivergence = bull
    ? (priceD <= priceRef * 1.005 && rsiD > rsiRef + 1.5) || (!isForming && rsiD <= 36 && rsiD > (rsi[Math.max(0, clampedD - 2)] ?? rsiD))
    : (priceD >= priceRef * 0.995 && rsiD < rsiRef - 1.5) || (!isForming && rsiD >= 64 && rsiD < (rsi[Math.max(0, clampedD - 2)] ?? rsiD));

  const macdSeries = macdData.macd;
  const histSeries = macdData.histogram;
  const macdRef = macdSeries[clampedRef] ?? 0;
  const macdD = macdSeries[clampedD] ?? 0;
  const histRef = histSeries[clampedRef] ?? 0;
  const histD = histSeries[clampedD] ?? 0;

  const macdDivergence = bull
    ? priceD <= priceRef * 1.005 && (macdD > macdRef || histD > histRef)
    : priceD >= priceRef * 0.995 && (macdD < macdRef || histD < histRef);

  let matchedCandle: DetectedCandlePattern | null = null;
  const scanStart = Math.max(0, clampedD - 2);
  const scanEnd = Math.min(bars.length - 1, clampedD + 2);
  for (let i = scanEnd; i >= scanStart; i--) {
    const c = candles[i];
    if (c && c.bull === bull) {
      matchedCandle = c;
      break;
    }
  }

  const partsEn: string[] = [];
  const partsAr: string[] = [];
  if (rsiDivergence) {
    partsEn.push("RSI divergence");
    partsAr.push("تباعد RSI");
  }
  if (macdDivergence) {
    partsEn.push("MACD divergence");
    partsAr.push("تباعد MACD");
  }
  if (matchedCandle) {
    partsEn.push(matchedCandle.nameEn);
    partsAr.push(matchedCandle.nameAr);
  }

  return {
    rsiDivergence,
    macdDivergence,
    reversalCandle: matchedCandle?.nameEn ?? null,
    reversalCandleAr: matchedCandle?.nameAr ?? null,
    summaryEn: partsEn.length > 0 ? partsEn.join(" + ") : isForming ? "Awaiting D-zone confirmation" : "Pure ratio completion",
    summaryAr: partsAr.length > 0 ? partsAr.join(" + ") : isForming ? "بانتظار التأكيد عند منطقة D" : "اكتمال النسب التوافقية",
  };
}

function buildPRZ(targets: number[], fallbackCenter: number, atrPad: number, symbol?: string): {
  low: number;
  high: number;
  center: number;
  label: string;
} {
  const valid = targets.filter((v) => Number.isFinite(v) && v > 0);
  if (valid.length === 0) {
    const low = Math.max(1e-9, fallbackCenter - atrPad * 0.35);
    const high = fallbackCenter + atrPad * 0.35;
    return {
      low,
      high,
      center: fallbackCenter,
      label: `PRZ ${formatAIPricePlain(low, symbol)}–${formatAIPricePlain(high, symbol)}`,
    };
  }
  let low = Math.min(...valid);
  let high = Math.max(...valid);
  const minBand = Math.max(atrPad * 0.4, fallbackCenter * 0.0025);
  if (high - low < minBand) {
    const mid = (low + high) / 2;
    low = Math.max(1e-9, mid - minBand / 2);
    high = mid + minBand / 2;
  }
  return {
    low,
    high,
    center: (low + high) / 2,
    label: `PRZ ${formatAIPricePlain(low, symbol)}–${formatAIPricePlain(high, symbol)}`,
  };
}

function computeTargetsAndInvalidation(
  pattern: HarmonicPatternName,
  direction: "bullish" | "bearish",
  aPrice: number,
  cPrice: number,
  dPrice: number,
  xPrice: number,
  prz: { low: number; high: number },
  atrVal: number,
  invalidationMode: "beyondX" | "beyondPRZ"
): { tp1: number; tp2: number; invalidationPrice: number } {
  const bull = direction === "bullish";
  const adSpan =
    pattern === "5-0"
      ? Math.max(Math.abs(aPrice - dPrice), Math.abs(cPrice - dPrice))
      : Math.abs(aPrice - dPrice);
  const tp1 = bull ? dPrice + adSpan * 0.382 : Math.max(1e-9, dPrice - adSpan * 0.382);
  const tp2 = bull ? dPrice + adSpan * 0.618 : Math.max(1e-9, dPrice - adSpan * 0.618);
  const buffer = Math.max(atrVal * 0.45, dPrice * 0.003);

  let invalidationPrice: number;
  if (invalidationMode === "beyondX") {
    invalidationPrice = bull ? Math.max(1e-9, Math.min(xPrice, prz.low) - buffer * 0.5) : Math.max(xPrice, prz.high) + buffer * 0.5;
  } else {
    invalidationPrice = bull ? Math.max(1e-9, Math.min(dPrice, prz.low) - buffer) : Math.max(dPrice, prz.high) + buffer;
  }
  return { tp1, tp2, invalidationPrice };
}

function toHarmonicPoint(label: string, pv: ZigZagPivot, projected = false): AIHarmonicPoint {
  return {
    label,
    price: pv.price,
    timestamp: pv.timestamp,
    barIndex: pv.barIndex,
    kind: pv.kind,
    projected,
  };
}

function evaluateXABCDWindow(
  pivots: [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot],
  spec: XABCDPatternSpec,
  tolerance: number,
  sensitivity: number,
  bars: SimpleBar[],
  atr: number[],
  rsi: number[],
  macdData: { macd: number[]; histogram: number[] },
  candles: Array<DetectedCandlePattern | null>,
  symbol?: string
): AIHarmonicPattern | null {
  const [X, A, B, C, D] = pivots;
  const xa = Math.abs(A.price - X.price);
  const ab = Math.abs(B.price - A.price);
  const bc = Math.abs(C.price - B.price);
  const cd = Math.abs(D.price - C.price);
  const ad = Math.abs(D.price - A.price);
  const xc = Math.abs(C.price - X.price);
  if (xa <= 1e-9 || ab <= 1e-9 || bc <= 1e-9 || cd <= 1e-9 || xc <= 1e-9) return null;

  // Bullish XABCD: X(low) -> A(high) -> B(low) -> C(high) -> D(low)
  // Bearish XABCD: X(high) -> A(low) -> B(high) -> C(low) -> D(high)
  const isBull = X.kind === "low" && A.kind === "high" && B.kind === "low" && C.kind === "high" && D.kind === "low";
  const isBear = X.kind === "high" && A.kind === "low" && B.kind === "high" && C.kind === "low" && D.kind === "high";
  if (!isBull && !isBear) return null;

  const direction: "bullish" | "bearish" = isBull ? "bullish" : "bearish";

  // Structural boundary checks
  if (spec.bBeyondX) {
    if (isBull ? B.price >= X.price : B.price <= X.price) return null;
  } else {
    if (isBull ? B.price <= X.price * (1 - tolerance * 0.25) : B.price >= X.price * (1 + tolerance * 0.25)) return null;
  }

  if (spec.cBeyondA) {
    if (isBull ? C.price <= A.price : C.price >= A.price) return null;
  } else {
    if (isBull ? C.price >= A.price * (1 + tolerance * 0.25) : C.price <= A.price * (1 - tolerance * 0.25)) return null;
  }

  if (spec.dBeyondX === "never") {
    if (isBull ? D.price <= X.price * (1 - tolerance * 0.3) : D.price >= X.price * (1 + tolerance * 0.3)) return null;
  } else if (spec.dBeyondX === "must") {
    if (isBull ? D.price >= X.price : D.price <= X.price) return null;
  }

  // Also ensure D goes beyond B in standard retracements (except 5-0 where D is 50% of BC above B)
  if (spec.name !== "5-0") {
    if (isBull ? D.price >= B.price : D.price <= B.price) return null;
  }

  const abXaRatio = ab / xa;
  const bcAbRatio = bc / ab;
  const cdBcRatio = cd / bc;
  const adXaRatio = ad / xa;
  const xcXaRatio = xc / xa;
  const cdXcRatio = cd / xc;

  const ratios: AIHarmonicRatio[] = [
    scoreRatio("AB/XA", abXaRatio, spec.abXa, tolerance),
    scoreRatio("BC/AB", bcAbRatio, spec.bcAb, tolerance),
  ];
  if (spec.cdBc) ratios.push(scoreRatio("CD/BC", cdBcRatio, spec.cdBc, tolerance));
  if (spec.adXa) ratios.push(scoreRatio("AD/XA", adXaRatio, spec.adXa, tolerance));
  if (spec.xcXa) ratios.push(scoreRatio("XC/XA", xcXaRatio, spec.xcXa, tolerance));
  if (spec.cdXc) ratios.push(scoreRatio("CD/XC", cdXcRatio, spec.cdXc, tolerance));

  if (ratios.some((r) => !r.passed)) return null;

  const baseScore = ratios.reduce((s, r) => s + r.accuracy, 0) / ratios.length;
  const refIdx = spec.dBeyondX === "must" ? B.barIndex : X.barIndex;
  const confirmation = evaluateConfirmations(
    bars,
    direction,
    refIdx,
    D.barIndex,
    rsi,
    macdData,
    candles,
    false
  );
  const confBonus =
    (confirmation.rsiDivergence ? 3 : 0) +
    (confirmation.macdDivergence ? 3 : 0) +
    (confirmation.reversalCandle ? 4 : 0);
  const accuracyScore = Math.max(55, Math.min(100, Math.round(baseScore + confBonus)));

  // Build PRZ cluster from ideal pattern projections
  const sign = isBull ? -1 : 1;
  const przTargets: number[] = [];
  if (spec.adXa) przTargets.push(A.price + sign * xa * spec.adXa[2]);
  if (spec.cdBc) przTargets.push(C.price + sign * bc * spec.cdBc[2]);
  if (spec.cdXc) przTargets.push(C.price + sign * xc * spec.cdXc[2]);
  przTargets.push(D.price);

  const curAtr = atr[Math.min(atr.length - 1, D.barIndex)] || Math.abs(D.price * 0.008);
  const prz = buildPRZ(przTargets, D.price, curAtr, symbol);
  const { tp1, tp2, invalidationPrice } = computeTargetsAndInvalidation(
    spec.name,
    direction,
    A.price,
    C.price,
    D.price,
    X.price,
    prz,
    curAtr,
    spec.invalidationMode
  );

  // Reject patterns that were already breached after D
  const tailBars = bars.slice(D.barIndex + 1);
  const invalidatedAfterD = tailBars.some((b) =>
    isBull ? b.close < invalidationPrice : b.close > invalidationPrice
  );
  if (invalidatedAfterD) return null;

  const dirEn = isBull ? "Bullish" : "Bearish";
  const dirAr = isBull ? "صاعد" : "هابط";
  const ratiosText = ratios.map((r) => `${r.leg} ${r.actual.toFixed(3)}`).join(", ");

  return {
    id: `harm-${spec.name.toLowerCase().replace(/[^a-z0-9]/g, "")}-${direction}-${X.barIndex}-${D.barIndex}`,
    pattern: spec.name,
    patternAr: spec.nameAr,
    direction,
    status: "completed",
    sensitivity,
    accuracyScore,
    points: [
      toHarmonicPoint("X", X),
      toHarmonicPoint("A", A),
      toHarmonicPoint("B", B),
      toHarmonicPoint("C", C),
      toHarmonicPoint("D", D),
    ],
    ratios,
    prz,
    invalidationPrice,
    tp1,
    tp2,
    formingDTarget: null,
    confirmation,
    summaryEn: `${dirEn} ${spec.name} (${accuracyScore}%): ${ratiosText}. PRZ ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}, TP1 ${formatAIPricePlain(tp1, symbol)}, TP2 ${formatAIPricePlain(tp2, symbol)}, Inv ${formatAIPricePlain(invalidationPrice, symbol)}.`,
    summaryAr: `نموذج ${spec.nameAr} (${spec.name}) ${dirAr} بدقة ${accuracyScore}%: منطقة الانعكاس PRZ عند ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}، هدف أول ${formatAIPricePlain(tp1, symbol)}، هدف ثاني ${formatAIPricePlain(tp2, symbol)}، الإلغاء ${formatAIPricePlain(invalidationPrice, symbol)}.`,
  };
}

function evaluateFormingXABC(
  pivots: [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot],
  spec: XABCDPatternSpec,
  tolerance: number,
  sensitivity: number,
  bars: SimpleBar[],
  atr: number[],
  rsi: number[],
  macdData: { macd: number[]; histogram: number[] },
  candles: Array<DetectedCandlePattern | null>,
  stepMs: number,
  symbol?: string
): AIHarmonicPattern | null {
  const [X, A, B, C] = pivots;
  const xa = Math.abs(A.price - X.price);
  const ab = Math.abs(B.price - A.price);
  const bc = Math.abs(C.price - B.price);
  const xc = Math.abs(C.price - X.price);
  if (xa <= 1e-9 || ab <= 1e-9 || bc <= 1e-9 || xc <= 1e-9) return null;

  const isBull = X.kind === "low" && A.kind === "high" && B.kind === "low" && C.kind === "high";
  const isBear = X.kind === "high" && A.kind === "low" && B.kind === "high" && C.kind === "low";
  if (!isBull && !isBear) return null;

  const direction: "bullish" | "bearish" = isBull ? "bullish" : "bearish";

  if (spec.bBeyondX) {
    if (isBull ? B.price >= X.price : B.price <= X.price) return null;
  } else {
    if (isBull ? B.price <= X.price * (1 - tolerance * 0.25) : B.price >= X.price * (1 + tolerance * 0.25)) return null;
  }
  if (spec.cBeyondA) {
    if (isBull ? C.price <= A.price : C.price >= A.price) return null;
  } else {
    if (isBull ? C.price >= A.price * (1 + tolerance * 0.25) : C.price <= A.price * (1 - tolerance * 0.25)) return null;
  }

  const abXaRatio = ab / xa;
  const bcAbRatio = bc / ab;
  const xcXaRatio = xc / xa;

  const ratios: AIHarmonicRatio[] = [
    scoreRatio("AB/XA", abXaRatio, spec.abXa, tolerance),
    scoreRatio("BC/AB", bcAbRatio, spec.bcAb, tolerance),
  ];
  if (spec.xcXa) ratios.push(scoreRatio("XC/XA", xcXaRatio, spec.xcXa, tolerance));
  if (ratios.some((r) => !r.passed)) return null;

  const sign = isBull ? -1 : 1;
  const targetCandidates: number[] = [];
  if (spec.adXa) targetCandidates.push(A.price + sign * xa * spec.adXa[2]);
  if (spec.cdBc) targetCandidates.push(C.price + sign * bc * spec.cdBc[2]);
  if (spec.cdXc) targetCandidates.push(C.price + sign * xc * spec.cdXc[2]);
  const projectedDPrice =
    targetCandidates.length > 0
      ? targetCandidates.reduce((s, v) => s + v, 0) / targetCandidates.length
      : A.price + sign * xa * 0.786;
  if (projectedDPrice <= 0) return null;

  const lastBar = bars[bars.length - 1];
  // Ensure price has started moving away from C toward projected D (or is near C without invalidating C)
  const cBroken = isBull ? lastBar.close > C.price * 1.02 : lastBar.close < C.price * 0.98;
  if (cBroken) return null;

  const curAtr = atr[atr.length - 1] || Math.abs(lastBar.close * 0.008);
  const prz = buildPRZ(targetCandidates, projectedDPrice, curAtr, symbol);
  const { tp1, tp2, invalidationPrice } = computeTargetsAndInvalidation(
    spec.name,
    direction,
    A.price,
    C.price,
    prz.center,
    X.price,
    prz,
    curAtr,
    spec.invalidationMode
  );

  // If price already breached invalidation past D, skip
  if (isBull ? lastBar.close < invalidationPrice : lastBar.close > invalidationPrice) return null;

  // Include projected D ratios for scoring & display
  const projCd = Math.abs(prz.center - C.price);
  if (spec.cdBc) ratios.push(scoreRatio("CD/BC", projCd / bc, spec.cdBc, tolerance));
  if (spec.adXa) ratios.push(scoreRatio("AD/XA", Math.abs(A.price - prz.center) / xa, spec.adXa, tolerance));
  if (spec.cdXc) ratios.push(scoreRatio("CD/XC", projCd / xc, spec.cdXc, tolerance));

  const baseScore = ratios.reduce((s, r) => s + r.accuracy, 0) / ratios.length;
  const confirmation = evaluateConfirmations(
    bars,
    direction,
    B.barIndex,
    bars.length - 1,
    rsi,
    macdData,
    candles,
    true
  );
  const accuracyScore = Math.max(55, Math.min(95, Math.round(baseScore - 4)));

  const projectedBarsAhead = Math.max(4, Math.round(((C.barIndex - B.barIndex) + (B.barIndex - A.barIndex)) * 0.5));
  const projectedTime = lastBar.timestamp + stepMs * Math.min(24, projectedBarsAhead);
  const projectedD: AIHarmonicPoint = {
    label: "D",
    price: prz.center,
    timestamp: projectedTime,
    barIndex: bars.length - 1 + Math.min(24, projectedBarsAhead),
    kind: isBull ? "low" : "high",
    projected: true,
  };

  const dirEn = isBull ? "Bullish" : "Bearish";
  const dirAr = isBull ? "صاعد" : "هابط";

  return {
    id: `harm-forming-${spec.name.toLowerCase().replace(/[^a-z0-9]/g, "")}-${direction}-${X.barIndex}-${C.barIndex}`,
    pattern: spec.name,
    patternAr: spec.nameAr,
    direction,
    status: "forming",
    sensitivity,
    accuracyScore,
    points: [
      toHarmonicPoint("X", X),
      toHarmonicPoint("A", A),
      toHarmonicPoint("B", B),
      toHarmonicPoint("C", C),
      projectedD,
    ],
    ratios,
    prz,
    invalidationPrice,
    tp1,
    tp2,
    formingDTarget: {
      low: prz.low,
      high: prz.high,
      projectedPrice: prz.center,
      projectedTime,
    },
    confirmation,
    summaryEn: `Forming ${dirEn} ${spec.name} (${accuracyScore}%): D-zone target ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}, post-D TP1 ${formatAIPricePlain(tp1, symbol)} / TP2 ${formatAIPricePlain(tp2, symbol)}.`,
    summaryAr: `نموذج ${spec.nameAr} (${spec.name}) ${dirAr} قيد التكوّن (${accuracyScore}%): هدف نقطة D عند ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}، وهدف الانعكاس TP1 ${formatAIPricePlain(tp1, symbol)}.`,
  };
}

function evaluateABCDWindow(
  pivots: [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot],
  tolerance: number,
  sensitivity: number,
  bars: SimpleBar[],
  atr: number[],
  rsi: number[],
  macdData: { macd: number[]; histogram: number[] },
  candles: Array<DetectedCandlePattern | null>,
  symbol?: string
): AIHarmonicPattern | null {
  const [A, B, C, D] = pivots;
  const ab = Math.abs(B.price - A.price);
  const bc = Math.abs(C.price - B.price);
  const cd = Math.abs(D.price - C.price);
  if (ab <= 1e-9 || bc <= 1e-9 || cd <= 1e-9) return null;

  // Bullish AB=CD: A(high) -> B(low) -> C(high < A) -> D(low < B)
  // Bearish AB=CD: A(low) -> B(high) -> C(low > A) -> D(high > B)
  const isBull = A.kind === "high" && B.kind === "low" && C.kind === "high" && D.kind === "low";
  const isBear = A.kind === "low" && B.kind === "high" && C.kind === "low" && D.kind === "high";
  if (!isBull && !isBear) return null;
  if (isBull && (C.price >= A.price || D.price >= B.price)) return null;
  if (isBear && (C.price <= A.price || D.price <= B.price)) return null;

  const bcAb = bc / ab;
  const cdBc = cd / bc;
  const cdAb = cd / ab;
  const ratios: AIHarmonicRatio[] = [
    scoreRatio("BC/AB", bcAb, [0.382, 0.886, 0.618], tolerance),
    scoreRatio("CD/BC", cdBc, [1.13, 2.618, 1.618], tolerance),
    scoreRatio("CD/AB", cdAb, [0.88, 1.38, 1.0], tolerance),
  ];
  if (ratios.some((r) => !r.passed)) return null;

  const direction: "bullish" | "bearish" = isBull ? "bullish" : "bearish";
  const sign = isBull ? -1 : 1;
  const curAtr = atr[Math.min(atr.length - 1, D.barIndex)] || Math.abs(D.price * 0.008);
  const prz = buildPRZ([C.price + sign * ab, C.price + sign * bc * 1.618, D.price], D.price, curAtr, symbol);
  const { tp1, tp2, invalidationPrice } = computeTargetsAndInvalidation(
    "AB=CD",
    direction,
    A.price,
    C.price,
    D.price,
    A.price,
    prz,
    curAtr,
    "beyondPRZ"
  );

  const tailBars = bars.slice(D.barIndex + 1);
  if (tailBars.some((b) => (isBull ? b.close < invalidationPrice : b.close > invalidationPrice))) return null;

  const confirmation = evaluateConfirmations(bars, direction, B.barIndex, D.barIndex, rsi, macdData, candles, false);
  const baseScore = ratios.reduce((s, r) => s + r.accuracy, 0) / ratios.length;
  const confBonus =
    (confirmation.rsiDivergence ? 3 : 0) +
    (confirmation.macdDivergence ? 3 : 0) +
    (confirmation.reversalCandle ? 4 : 0);
  const accuracyScore = Math.max(55, Math.min(100, Math.round(baseScore + confBonus)));

  return {
    id: `harm-abcd-${direction}-${A.barIndex}-${D.barIndex}`,
    pattern: "AB=CD",
    patternAr: "AB=CD",
    direction,
    status: "completed",
    sensitivity,
    accuracyScore,
    points: [
      toHarmonicPoint("A", A),
      toHarmonicPoint("B", B),
      toHarmonicPoint("C", C),
      toHarmonicPoint("D", D),
    ],
    ratios,
    prz,
    invalidationPrice,
    tp1,
    tp2,
    formingDTarget: null,
    confirmation,
    summaryEn: `${isBull ? "Bullish" : "Bearish"} AB=CD (${accuracyScore}%): CD/AB ${cdAb.toFixed(3)}, PRZ ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}, TP1 ${formatAIPricePlain(tp1, symbol)}, TP2 ${formatAIPricePlain(tp2, symbol)}.`,
    summaryAr: `نموذج AB=CD ${isBull ? "صاعد" : "هابط"} بدقة ${accuracyScore}%: منطقة الانعكاس ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}، TP1 ${formatAIPricePlain(tp1, symbol)}.`,
  };
}

function evaluateFormingABCD(
  pivots: [ZigZagPivot, ZigZagPivot, ZigZagPivot],
  tolerance: number,
  sensitivity: number,
  bars: SimpleBar[],
  atr: number[],
  rsi: number[],
  macdData: { macd: number[]; histogram: number[] },
  candles: Array<DetectedCandlePattern | null>,
  stepMs: number,
  symbol?: string
): AIHarmonicPattern | null {
  const [A, B, C] = pivots;
  const ab = Math.abs(B.price - A.price);
  const bc = Math.abs(C.price - B.price);
  if (ab <= 1e-9 || bc <= 1e-9) return null;

  const isBull = A.kind === "high" && B.kind === "low" && C.kind === "high";
  const isBear = A.kind === "low" && B.kind === "high" && C.kind === "low";
  if (!isBull && !isBear) return null;
  if (isBull && C.price >= A.price) return null;
  if (isBear && C.price <= A.price) return null;

  const bcAb = bc / ab;
  const rBcAb = scoreRatio("BC/AB", bcAb, [0.382, 0.886, 0.618], tolerance);
  if (!rBcAb.passed) return null;

  const direction: "bullish" | "bearish" = isBull ? "bullish" : "bearish";
  const sign = isBull ? -1 : 1;
  const eqD = C.price + sign * ab;
  const recipExt = bcAb > 0 ? Math.min(2.618, Math.max(1.13, 1 / bcAb)) : 1.618;
  const fibD = C.price + sign * bc * recipExt;
  if (eqD <= 0 || fibD <= 0) return null;

  const lastBar = bars[bars.length - 1];
  if (isBull ? lastBar.close > C.price * 1.02 : lastBar.close < C.price * 0.98) return null;

  const curAtr = atr[atr.length - 1] || Math.abs(lastBar.close * 0.008);
  const prz = buildPRZ([eqD, fibD], (eqD + fibD) / 2, curAtr, symbol);
  const { tp1, tp2, invalidationPrice } = computeTargetsAndInvalidation(
    "AB=CD",
    direction,
    A.price,
    C.price,
    prz.center,
    A.price,
    prz,
    curAtr,
    "beyondPRZ"
  );
  if (isBull ? lastBar.close < invalidationPrice : lastBar.close > invalidationPrice) return null;

  const projCd = Math.abs(prz.center - C.price);
  const ratios: AIHarmonicRatio[] = [
    rBcAb,
    scoreRatio("CD/BC", projCd / bc, [1.13, 2.618, 1.618], tolerance),
    scoreRatio("CD/AB", projCd / ab, [0.88, 1.38, 1.0], tolerance),
  ];
  const baseScore = ratios.reduce((s, r) => s + r.accuracy, 0) / ratios.length;
  const accuracyScore = Math.max(55, Math.min(92, Math.round(baseScore - 5)));
  const projectedBarsAhead = Math.max(4, Math.min(20, B.barIndex - A.barIndex));
  const projectedTime = lastBar.timestamp + stepMs * projectedBarsAhead;
  const confirmation = evaluateConfirmations(bars, direction, B.barIndex, bars.length - 1, rsi, macdData, candles, true);

  return {
    id: `harm-forming-abcd-${direction}-${A.barIndex}-${C.barIndex}`,
    pattern: "AB=CD",
    patternAr: "AB=CD",
    direction,
    status: "forming",
    sensitivity,
    accuracyScore,
    points: [
      toHarmonicPoint("A", A),
      toHarmonicPoint("B", B),
      toHarmonicPoint("C", C),
      {
        label: "D",
        price: prz.center,
        timestamp: projectedTime,
        barIndex: bars.length - 1 + projectedBarsAhead,
        kind: isBull ? "low" : "high",
        projected: true,
      },
    ],
    ratios,
    prz,
    invalidationPrice,
    tp1,
    tp2,
    formingDTarget: {
      low: prz.low,
      high: prz.high,
      projectedPrice: prz.center,
      projectedTime,
    },
    confirmation,
    summaryEn: `Forming ${isBull ? "Bullish" : "Bearish"} AB=CD (${accuracyScore}%): D-zone target ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}.`,
    summaryAr: `نموذج AB=CD ${isBull ? "صاعد" : "هابط"} قيد التكوّن (${accuracyScore}%): هدف D عند ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}.`,
  };
}

function evaluateThreeDrivesWindow(
  pivots: [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot],
  tolerance: number,
  sensitivity: number,
  bars: SimpleBar[],
  atr: number[],
  rsi: number[],
  macdData: { macd: number[]; histogram: number[] },
  candles: Array<DetectedCandlePattern | null>,
  symbol?: string
): AIHarmonicPattern | null {
  const [p0, p1, pA, p2, pB, p3] = pivots;
  const leg01 = Math.abs(p1.price - p0.price);
  const leg1A = Math.abs(pA.price - p1.price);
  const legA2 = Math.abs(p2.price - pA.price);
  const leg2B = Math.abs(pB.price - p2.price);
  const legB3 = Math.abs(p3.price - pB.price);
  if (leg01 <= 1e-9 || leg1A <= 1e-9 || legA2 <= 1e-9 || leg2B <= 1e-9 || legB3 <= 1e-9) return null;

  // Bullish 3-Drives (3 falling drives, reversing up at Drive 3): 0(high)-1(low)-A(high)-2(low)-B(high)-3(low)
  const isBull =
    p0.kind === "high" && p1.kind === "low" && pA.kind === "high" && p2.kind === "low" && pB.kind === "high" && p3.kind === "low";
  const isBear =
    p0.kind === "low" && p1.kind === "high" && pA.kind === "low" && p2.kind === "high" && pB.kind === "low" && p3.kind === "high";
  if (!isBull && !isBear) return null;

  if (isBull && !(p2.price < p1.price && p3.price < p2.price && pA.price < p0.price && pB.price < pA.price)) return null;
  if (isBear && !(p2.price > p1.price && p3.price > p2.price && pA.price > p0.price && pB.price > pA.price)) return null;

  const ratios: AIHarmonicRatio[] = [
    scoreRatio("R1", leg1A / leg01, [0.5, 0.786, 0.618], tolerance),
    scoreRatio("D2", legA2 / leg1A, [1.13, 1.618, 1.272], tolerance),
    scoreRatio("R2", leg2B / legA2, [0.5, 0.786, 0.618], tolerance),
    scoreRatio("D3", legB3 / leg2B, [1.13, 1.618, 1.272], tolerance),
  ];
  if (ratios.some((r) => !r.passed)) return null;

  const direction: "bullish" | "bearish" = isBull ? "bullish" : "bearish";
  const sign = isBull ? -1 : 1;
  const curAtr = atr[Math.min(atr.length - 1, p3.barIndex)] || Math.abs(p3.price * 0.008);
  const prz = buildPRZ([pB.price + sign * leg2B * 1.272, pB.price + sign * leg2B * 1.618, p3.price], p3.price, curAtr, symbol);
  const { tp1, tp2, invalidationPrice } = computeTargetsAndInvalidation(
    "3-Drives",
    direction,
    p0.price,
    pB.price,
    p3.price,
    p0.price,
    prz,
    curAtr,
    "beyondPRZ"
  );

  if (bars.slice(p3.barIndex + 1).some((b) => (isBull ? b.close < invalidationPrice : b.close > invalidationPrice))) {
    return null;
  }

  const confirmation = evaluateConfirmations(bars, direction, p2.barIndex, p3.barIndex, rsi, macdData, candles, false);
  const baseScore = ratios.reduce((s, r) => s + r.accuracy, 0) / ratios.length;
  const confBonus =
    (confirmation.rsiDivergence ? 3 : 0) +
    (confirmation.macdDivergence ? 3 : 0) +
    (confirmation.reversalCandle ? 4 : 0);
  const accuracyScore = Math.max(55, Math.min(100, Math.round(baseScore + confBonus)));

  return {
    id: `harm-3drives-${direction}-${p0.barIndex}-${p3.barIndex}`,
    pattern: "3-Drives",
    patternAr: "ثلاث دفعات 3-Drives",
    direction,
    status: "completed",
    sensitivity,
    accuracyScore,
    points: [
      toHarmonicPoint("0", p0),
      toHarmonicPoint("1", p1),
      toHarmonicPoint("A", pA),
      toHarmonicPoint("2", p2),
      toHarmonicPoint("B", pB),
      toHarmonicPoint("3", p3),
    ],
    ratios,
    prz,
    invalidationPrice,
    tp1,
    tp2,
    formingDTarget: null,
    confirmation,
    summaryEn: `${isBull ? "Bullish" : "Bearish"} 3-Drives (${accuracyScore}%): Drive 3 completed at PRZ ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}, TP1 ${formatAIPricePlain(tp1, symbol)}, TP2 ${formatAIPricePlain(tp2, symbol)}.`,
    summaryAr: `نموذج 3-Drives ${isBull ? "صاعد" : "هابط"} بدقة ${accuracyScore}%: اكتملت الدفعة الثالثة عند ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}، TP1 ${formatAIPricePlain(tp1, symbol)}.`,
  };
}

function evaluateFormingThreeDrives(
  pivots: [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot],
  tolerance: number,
  sensitivity: number,
  bars: SimpleBar[],
  atr: number[],
  rsi: number[],
  macdData: { macd: number[]; histogram: number[] },
  candles: Array<DetectedCandlePattern | null>,
  stepMs: number,
  symbol?: string
): AIHarmonicPattern | null {
  const [p0, p1, pA, p2, pB] = pivots;
  const leg01 = Math.abs(p1.price - p0.price);
  const leg1A = Math.abs(pA.price - p1.price);
  const legA2 = Math.abs(p2.price - pA.price);
  const leg2B = Math.abs(pB.price - p2.price);
  if (leg01 <= 1e-9 || leg1A <= 1e-9 || legA2 <= 1e-9 || leg2B <= 1e-9) return null;

  const isBull = p0.kind === "high" && p1.kind === "low" && pA.kind === "high" && p2.kind === "low" && pB.kind === "high";
  const isBear = p0.kind === "low" && p1.kind === "high" && pA.kind === "low" && p2.kind === "high" && pB.kind === "low";
  if (!isBull && !isBear) return null;
  if (isBull && !(p2.price < p1.price && pA.price < p0.price && pB.price < pA.price)) return null;
  if (isBear && !(p2.price > p1.price && pA.price > p0.price && pB.price > pA.price)) return null;

  const r1 = scoreRatio("R1", leg1A / leg01, [0.5, 0.786, 0.618], tolerance);
  const d2 = scoreRatio("D2", legA2 / leg1A, [1.13, 1.618, 1.272], tolerance);
  const r2 = scoreRatio("R2", leg2B / legA2, [0.5, 0.786, 0.618], tolerance);
  if (!r1.passed || !d2.passed || !r2.passed) return null;

  const direction: "bullish" | "bearish" = isBull ? "bullish" : "bearish";
  const sign = isBull ? -1 : 1;
  const target127 = pB.price + sign * leg2B * 1.272;
  const target161 = pB.price + sign * leg2B * 1.618;
  if (target127 <= 0) return null;

  const lastBar = bars[bars.length - 1];
  if (isBull ? lastBar.close > pB.price * 1.02 : lastBar.close < pB.price * 0.98) return null;

  const curAtr = atr[atr.length - 1] || Math.abs(lastBar.close * 0.008);
  const prz = buildPRZ([target127, target161], target127, curAtr, symbol);
  const { tp1, tp2, invalidationPrice } = computeTargetsAndInvalidation(
    "3-Drives",
    direction,
    p0.price,
    pB.price,
    prz.center,
    p0.price,
    prz,
    curAtr,
    "beyondPRZ"
  );
  if (isBull ? lastBar.close < invalidationPrice : lastBar.close > invalidationPrice) return null;

  const d3 = scoreRatio("D3", Math.abs(prz.center - pB.price) / leg2B, [1.13, 1.618, 1.272], tolerance);
  const ratios = [r1, d2, r2, d3];
  const baseScore = ratios.reduce((s, r) => s + r.accuracy, 0) / ratios.length;
  const accuracyScore = Math.max(55, Math.min(93, Math.round(baseScore - 4)));
  const projectedBarsAhead = Math.max(4, Math.min(20, p2.barIndex - pA.barIndex));
  const projectedTime = lastBar.timestamp + stepMs * projectedBarsAhead;
  const confirmation = evaluateConfirmations(bars, direction, p2.barIndex, bars.length - 1, rsi, macdData, candles, true);

  return {
    id: `harm-forming-3drives-${direction}-${p0.barIndex}-${pB.barIndex}`,
    pattern: "3-Drives",
    patternAr: "ثلاث دفعات 3-Drives",
    direction,
    status: "forming",
    sensitivity,
    accuracyScore,
    points: [
      toHarmonicPoint("0", p0),
      toHarmonicPoint("1", p1),
      toHarmonicPoint("A", pA),
      toHarmonicPoint("2", p2),
      toHarmonicPoint("B", pB),
      {
        label: "3",
        price: prz.center,
        timestamp: projectedTime,
        barIndex: bars.length - 1 + projectedBarsAhead,
        kind: isBull ? "low" : "high",
        projected: true,
      },
    ],
    ratios,
    prz,
    invalidationPrice,
    tp1,
    tp2,
    formingDTarget: {
      low: prz.low,
      high: prz.high,
      projectedPrice: prz.center,
      projectedTime,
    },
    confirmation,
    summaryEn: `Forming ${isBull ? "Bullish" : "Bearish"} 3-Drives (${accuracyScore}%): Drive 3 target ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}.`,
    summaryAr: `نموذج 3-Drives ${isBull ? "صاعد" : "هابط"} قيد التكوّن (${accuracyScore}%): هدف الدفعة الثالثة عند ${formatAIPricePlain(prz.low, symbol)}–${formatAIPricePlain(prz.high, symbol)}.`,
  };
}

/**
 * Multi-sensitivity zero-cost local Harmonic Analysis detector.
 * Scans completed and forming patterns across Gartley, Bat, Alt Bat, Butterfly,
 * Crab, Deep Crab, Cypher, Shark, 5-0, AB=CD, and 3-Drives.
 */
export function detectHarmonicPatterns(
  bars: SimpleBar[],
  symbol?: string,
  options?: HarmonicDetectionOptions
): HarmonicDetectionResult {
  if (bars.length < 18) return { primary: null, alternate: null, patterns: [] };

  const tolerance = Math.max(0.01, Math.min(0.25, options?.tolerance ?? 0.06));
  const sensitivities = options?.sensitivities ?? [2.4, 1.75, 1.25, 0.85];
  const includeForming = options?.includeForming ?? true;

  const stepMs = medianBarStepMs(bars);
  const atr = computeATRSeries(bars, 14);
  const rsi = computeRSISeries(bars, 14);
  const macdData = computeMACDSeries(bars);
  const candles = detectCandlePatterns(bars);

  const rawCandidates: AIHarmonicPattern[] = [];

  for (const sens of sensitivities) {
    const pivots = extractZigZagPivots(bars, sens);
    if (pivots.length < 4) continue;

    // 1. Completed XABCD (check last 3 ending pivot offsets so recent completions aren't masked)
    if (pivots.length >= 5) {
      for (const offset of [0, 1, 2]) {
        const end = pivots.length - offset;
        if (end < 5) break;
        const win5 = pivots.slice(end - 5, end) as [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot];
        // Ignore stale completions far from the current bar
        if (bars.length - 1 - win5[4].barIndex > 45) continue;
        for (const spec of HARMONIC_XABCD_SPECS) {
          const hit = evaluateXABCDWindow(win5, spec, tolerance, sens, bars, atr, rsi, macdData, candles, symbol);
          if (hit) rawCandidates.push(hit);
        }
      }
    }

    // 2. Completed AB=CD
    if (pivots.length >= 4) {
      for (const offset of [0, 1]) {
        const end = pivots.length - offset;
        if (end < 4) break;
        const win4 = pivots.slice(end - 4, end) as [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot];
        if (bars.length - 1 - win4[3].barIndex > 40) continue;
        const hitAbcd = evaluateABCDWindow(win4, tolerance, sens, bars, atr, rsi, macdData, candles, symbol);
        if (hitAbcd) rawCandidates.push(hitAbcd);
      }
    }

    // 3. Completed 3-Drives
    if (pivots.length >= 6) {
      for (const offset of [0, 1]) {
        const end = pivots.length - offset;
        if (end < 6) break;
        const win6 = pivots.slice(end - 6, end) as [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot];
        if (bars.length - 1 - win6[5].barIndex > 45) continue;
        const hit3d = evaluateThreeDrivesWindow(win6, tolerance, sens, bars, atr, rsi, macdData, candles, symbol);
        if (hit3d) rawCandidates.push(hit3d);
      }
    }

    // 4. Forming (emerging) patterns anchored at the latest pivot OR the pivot right before the active C->D terminal leg
    if (includeForming) {
      const formOffsets5 = pivots.length >= 5 ? [0, 1] : pivots.length >= 4 ? [0] : [];
      for (const fOff of formOffsets5) {
        const end = pivots.length - fOff;
        const win4 = pivots.slice(end - 4, end) as [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot];
        if (bars.length - 1 - win4[3].barIndex <= 32) {
          for (const spec of HARMONIC_XABCD_SPECS) {
            const formingHit = evaluateFormingXABC(
              win4,
              spec,
              tolerance,
              sens,
              bars,
              atr,
              rsi,
              macdData,
              candles,
              stepMs,
              symbol
            );
            if (formingHit) rawCandidates.push(formingHit);
          }
        }
      }
      const formOffsets4 = pivots.length >= 4 ? [0, 1] : pivots.length >= 3 ? [0] : [];
      for (const fOff of formOffsets4) {
        const end = pivots.length - fOff;
        const win3 = pivots.slice(end - 3, end) as [ZigZagPivot, ZigZagPivot, ZigZagPivot];
        if (bars.length - 1 - win3[2].barIndex <= 32) {
          const formingAbcd = evaluateFormingABCD(win3, tolerance, sens, bars, atr, rsi, macdData, candles, stepMs, symbol);
          if (formingAbcd) rawCandidates.push(formingAbcd);
        }
      }
      const formOffsets6 = pivots.length >= 6 ? [0, 1] : pivots.length >= 5 ? [0] : [];
      for (const fOff of formOffsets6) {
        const end = pivots.length - fOff;
        const win5 = pivots.slice(end - 5, end) as [ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot, ZigZagPivot];
        if (bars.length - 1 - win5[4].barIndex <= 32) {
          const forming3d = evaluateFormingThreeDrives(win5, tolerance, sens, bars, atr, rsi, macdData, candles, stepMs, symbol);
          if (forming3d) rawCandidates.push(forming3d);
        }
      }
    }
  }

  // Deduplicate by pattern + direction + status + anchor timestamps
  const deduped = new Map<string, AIHarmonicPattern>();
  for (const cand of rawCandidates) {
    const key = `${cand.pattern}:${cand.direction}:${cand.status}:${cand.points[0]?.timestamp}:${cand.points[cand.points.length - 1]?.timestamp}`;
    const existing = deduped.get(key);
    if (!existing || cand.accuracyScore > existing.accuracyScore) {
      deduped.set(key, cand);
    }
  }

  const patterns = Array.from(deduped.values()).sort((a, b) => {
    const lastIdxA = a.points[a.points.length - 1]?.barIndex ?? 0;
    const lastIdxB = b.points[b.points.length - 1]?.barIndex ?? 0;
    const scoreA = a.accuracyScore + (a.status === "completed" ? 6 : 0) + Math.min(8, lastIdxA * 0.04);
    const scoreB = b.accuracyScore + (b.status === "completed" ? 6 : 0) + Math.min(8, lastIdxB * 0.04);
    return scoreB - scoreA;
  });

  const primary = patterns[0] ?? null;
  const alternate =
    patterns.find((p) => p.id !== primary?.id && (p.pattern !== primary?.pattern || p.direction !== primary?.direction || p.status !== primary?.status)) ??
    patterns[1] ??
    null;

  return { primary, alternate, patterns: patterns.slice(0, 6) };
}
