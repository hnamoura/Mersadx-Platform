import {
  computeATRSeries,
  computeRSISeries,
  detectElliottWaves,
  extractZigZagPivots,
  medianBarStepMs,
  type SimpleBar,
} from "./elliott-engine";
export type { SimpleBar };
import { detectHarmonicPatterns } from "./harmonic-engine";
import { detectWyckoffStructure } from "./wyckoff-engine";
import { detectClassicalPatterns } from "./patterns-engine";
import { detectPriceActionAndSD } from "./price-action-engine";
import { detectLiquidityAndOrderFlow } from "./liquidity-engine";
import { detectDivergences } from "./divergence-engine";
import { computeVolumeProfile } from "./volume-profile-engine";
import { analyzeGannCycles, classifyMarketRegime } from "./regime-gann-engine";
import { formatAIPricePlain } from "./format";
import { runMultiSchoolConsensus } from "./consensus-engine";
import { SELECTABLE_SCHOOLS, normalizeSelectedSchools } from "./types";
import { detectCandlePatterns } from "@/lib/candle-patterns";
import type {
  AIAnalysisPayload,
  AICandleConfirmation,
  AIChartPattern,
  AIDivergenceSignal,
  AIFibLevel,
  AIGannCyclesAnalysis,
  AIHarmonicPattern,
  AILiquidityAnalysis,
  AIPriceActionAnalysis,
  AIRegimeAnalysis,
  AIScenarioCase,
  AISchool,
  AIStructureBreak,
  AITradeSetup,
  AIVolumeProfileAnalysis,
  AIWyckoffAnalysis,
  AIZone,
  MtfTimeframeSignal,
} from "./types";

export function computeFibLadder(bars: SimpleBar[]): {
  levels: AIFibLevel[];
  oteZone: AIZone | null;
  trend: "bullish" | "bearish";
} {
  if (bars.length < 10) return { levels: [], oteZone: null, trend: "bullish" };
  let hiIdx = 0;
  let loIdx = 0;
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].high >= bars[hiIdx].high) hiIdx = i;
    if (bars[i].low <= bars[loIdx].low) loIdx = i;
  }
  const hi = bars[hiIdx].high;
  const lo = bars[loIdx].low;
  const span = hi - lo;
  if (span <= 0) return { levels: [], oteZone: null, trend: "bullish" };

  const bullish = loIdx < hiIdx;
  const fromTime = bars[Math.min(hiIdx, loIdx)].timestamp;
  const toTime = bars[bars.length - 1].timestamp + medianBarStepMs(bars) * 4;
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0];

  const levels: AIFibLevel[] = ratios.map((r) => {
    const px = bullish ? hi - span * r : lo + span * r;
    return {
      ratio: r,
      label: `${(r * 100).toFixed(r === 0 || r === 0.5 || r === 1 ? 0 : 1)}%`,
      price: px,
      isGolden: r === 0.618 || r === 0.786,
      fromTime,
      toTime,
    };
  });

  const p618 = levels.find((l) => l.ratio === 0.618)!.price;
  const p786 = levels.find((l) => l.ratio === 0.786)!.price;
  const oteZone: AIZone = {
    id: `zone-ote-${fromTime}`,
    type: "OTE",
    label: bullish ? "Golden Pocket / OTE (61.8%–78.6%)" : "Bearish OTE Retrace (61.8%–78.6%)",
    price_high: Math.max(p618, p786),
    price_low: Math.min(p618, p786),
    time_start: fromTime,
    time_end: bars[bars.length - 1].timestamp,
    color: "#a855f7",
    status: "fresh",
    confidence: 78,
    rationale: "Optimal Trade Entry golden retracement pocket derived from full swing range.",
  };

  return { levels, oteZone, trend: bullish ? "bullish" : "bearish" };
}

export function detectStructureAndZones(bars: SimpleBar[]): {
  zones: AIZone[];
  breaks: AIStructureBreak[];
  trend: "bullish" | "bearish" | "neutral";
} {
  const n = bars.length;
  if (n < 12) return { zones: [], breaks: [], trend: "neutral" };

  const lastBar = bars[n - 1];
  const atr = computeATRSeries(bars, 14);
  const pivots = extractZigZagPivots(bars, 1.6);
  const breaks: AIStructureBreak[] = [];
  let currentDir: "bullish" | "bearish" | null = null;
  let lastHighPivot: (typeof pivots)[number] | null = null;
  let lastLowPivot: (typeof pivots)[number] | null = null;

  for (const pv of pivots) {
    if (pv.kind === "high") {
      const tag = lastHighPivot ? (pv.price > lastHighPivot.price ? "HH" : "LH") : undefined;
      if (lastHighPivot && pv.price > lastHighPivot.price) {
        const breakBar = bars.find((b, idx) => idx > lastHighPivot!.barIndex && b.close > lastHighPivot!.price);
        if (breakBar) {
          const isChoch = currentDir === "bearish";
          breaks.push({
            id: `brk-${lastHighPivot.barIndex}-${pv.barIndex}`,
            kind: isChoch ? "CHoCH" : "BOS",
            direction: "bullish",
            price: lastHighPivot.price,
            fromTime: lastHighPivot.timestamp,
            toTime: breakBar.timestamp,
            swingTag: tag,
          });
          currentDir = "bullish";
        }
      }
      lastHighPivot = pv;
    } else {
      const tag = lastLowPivot ? (pv.price < lastLowPivot.price ? "LL" : "HL") : undefined;
      if (lastLowPivot && pv.price < lastLowPivot.price) {
        const breakBar = bars.find((b, idx) => idx > lastLowPivot!.barIndex && b.close < lastLowPivot!.price);
        if (breakBar) {
          const isChoch = currentDir === "bullish";
          breaks.push({
            id: `brk-${lastLowPivot.barIndex}-${pv.barIndex}`,
            kind: isChoch ? "CHoCH" : "BOS",
            direction: "bearish",
            price: lastLowPivot.price,
            fromTime: lastLowPivot.timestamp,
            toTime: breakBar.timestamp,
            swingTag: tag,
          });
          currentDir = "bearish";
        }
      }
      lastLowPivot = pv;
    }
  }

  const zones: AIZone[] = [];

  // 1. 3-bar Fair Value Gaps (FVG) + real mitigation tracking
  for (let i = Math.max(2, n - 90); i < n; i++) {
    const a = bars[i - 2];
    const c = bars[i];
    const curAtr = atr[i] || c.close * 0.004;
    if (c.low > a.high && c.low - a.high > curAtr * 0.18) {
      let mitigated = false;
      for (let j = i + 1; j < n; j++) {
        if (bars[j].close < a.high) {
          mitigated = true;
          break;
        }
      }
      zones.push({
        id: `fvg-bull-${c.timestamp}`,
        type: "FVG",
        label: `Bullish FVG${mitigated ? " (Mitigated)" : ""}`,
        price_high: c.low,
        price_low: a.high,
        time_start: a.timestamp,
        time_end: lastBar.timestamp,
        color: "#22c55e",
        status: mitigated ? "mitigated" : "fresh",
        confidence: mitigated ? 45 : 79,
        rationale: "3-candle bullish liquidity imbalance remaining unfilled at origin bar.",
      });
    } else if (a.low > c.high && a.low - c.high > curAtr * 0.18) {
      let mitigated = false;
      for (let j = i + 1; j < n; j++) {
        if (bars[j].close > a.low) {
          mitigated = true;
          break;
        }
      }
      zones.push({
        id: `fvg-bear-${c.timestamp}`,
        type: "FVG",
        label: `Bearish FVG${mitigated ? " (Mitigated)" : ""}`,
        price_high: a.low,
        price_low: c.high,
        time_start: a.timestamp,
        time_end: lastBar.timestamp,
        color: "#ef4444",
        status: mitigated ? "mitigated" : "fresh",
        confidence: mitigated ? 45 : 79,
        rationale: "3-candle bearish liquidity imbalance above price.",
      });
    }
  }

  // 2. Impulse Order Blocks (OB) / Supply & Demand zones
  for (let i = Math.max(3, n - 100); i < n - 2; i++) {
    const b0 = bars[i];
    const b1 = bars[i + 1];
    const b2 = bars[i + 2];
    const curAtr = atr[i] || b0.close * 0.005;
    if (b0.close < b0.open && b1.close > b1.open && b2.close - b0.low > curAtr * 1.65) {
      let mitigated = false;
      for (let j = i + 3; j < n; j++) {
        if (bars[j].close < b0.low) {
          mitigated = true;
          break;
        }
      }
      zones.push({
        id: `ob-bull-${b0.timestamp}`,
        type: "OB",
        label: `Bullish OB / Demand${mitigated ? " (Tested)" : ""}`,
        price_high: Math.max(b0.open, b0.close),
        price_low: b0.low,
        time_start: b0.timestamp,
        time_end: lastBar.timestamp,
        color: "#22c55e",
        status: mitigated ? "mitigated" : "fresh",
        confidence: mitigated ? 52 : 84,
        rationale: "Last bearish candle before strong impulsive displacement upward.",
      });
    } else if (b0.close > b0.open && b1.close < b1.open && b0.high - b2.close > curAtr * 1.65) {
      let mitigated = false;
      for (let j = i + 3; j < n; j++) {
        if (bars[j].close > b0.high) {
          mitigated = true;
          break;
        }
      }
      zones.push({
        id: `ob-bear-${b0.timestamp}`,
        type: "OB",
        label: `Bearish OB / Supply${mitigated ? " (Tested)" : ""}`,
        price_high: b0.high,
        price_low: Math.min(b0.open, b0.close),
        time_start: b0.timestamp,
        time_end: lastBar.timestamp,
        color: "#ef4444",
        status: mitigated ? "mitigated" : "fresh",
        confidence: mitigated ? 52 : 84,
        rationale: "Last bullish candle before strong impulsive displacement downward.",
      });
    }
  }

  // Keep highest-quality zones (prefer fresh, most recent)
  zones.sort((a, b) => {
    const freshScore = (b.status === "fresh" ? 1 : 0) - (a.status === "fresh" ? 1 : 0);
    if (freshScore !== 0) return freshScore;
    return b.time_start - a.time_start;
  });

  // 3. Always surface top Swing Resistance & Support SR zones
  if (lastHighPivot) {
    zones.push({
      id: `sr-res-${lastHighPivot.timestamp}`,
      type: "SR",
      label: "Swing Resistance",
      price_high: lastHighPivot.price * 1.002,
      price_low: lastHighPivot.price * 0.998,
      time_start: lastHighPivot.timestamp,
      time_end: lastBar.timestamp,
      color: "#f59e0b",
      status: "fresh",
      confidence: 74,
      rationale: "Recent verified structural swing high acting as liquidity resistance.",
    });
  }
  if (lastLowPivot) {
    zones.push({
      id: `sr-sup-${lastLowPivot.timestamp}`,
      type: "SR",
      label: "Swing Support",
      price_high: lastLowPivot.price * 1.002,
      price_low: lastLowPivot.price * 0.998,
      time_start: lastLowPivot.timestamp,
      time_end: lastBar.timestamp,
      color: "#38bdf8",
      status: "fresh",
      confidence: 74,
      rationale: "Recent verified structural swing low acting as demand support.",
    });
  }

  return {
    zones: zones.slice(0, 6),
    breaks: breaks.slice(-6),
    trend: currentDir ?? (lastBar.close >= bars[0].close ? "bullish" : "bearish"),
  };
}

function computeLastEMA(values: number[], period: number): number {
  if (values.length === 0) return 0;
  const k = 2 / (period + 1);
  let ema = values[0];
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
  }
  return ema;
}

/** Detect classic ZigZag chart patterns and recent candlestick confirmations overlapping active zones. */
export function detectPatternsAndCandles(
  bars: SimpleBar[],
  zones: AIZone[]
): { chartPatterns: AIChartPattern[]; candleConfirmations: AICandleConfirmation[] } {
  const candleConfirmations: AICandleConfirmation[] = [];
  if (bars.length < 20) return { chartPatterns: [], candleConfirmations };

  const chartPatterns = detectClassicalPatterns(bars);

  const detectedCandles = detectCandlePatterns(bars);
  const seenKeys = new Set<string>();
  const freshZones = zones.filter((z) => z.status === "fresh");
  const startScan = Math.max(0, bars.length - 18);
  for (let i = bars.length - 1; i >= startScan && candleConfirmations.length < 3; i--) {
    const pat = detectedCandles[i];
    if (!pat) continue;
    const bar = bars[i];
    const nearZone = freshZones.some(
      (z) => bar.high >= z.price_low * 0.992 && bar.low <= z.price_high * 1.008
    );
    const isLatestBars = i >= bars.length - 3;
    if (!nearZone && !isLatestBars) continue;
    if (seenKeys.has(pat.code)) continue;
    seenKeys.add(pat.code);
    candleConfirmations.push({
      patternKey: pat.code,
      nameEn: pat.nameEn,
      nameAr: pat.nameAr,
      bias: pat.bull === true ? "bullish" : pat.bull === false ? "bearish" : "neutral",
      price: bar.close,
      timestamp: bar.timestamp,
    });
  }

  return {
    chartPatterns,
    candleConfirmations,
  };
}

/** Evaluate directional bias, EMA(20/50) alignment, RSI(14), BOS/CHoCH & key level proximity for one timeframe. */
export function evaluateTimeframeSignal(timeframe: string, bars: SimpleBar[]): MtfTimeframeSignal {
  if (bars.length < 15) {
    return {
      timeframe,
      bias: "neutral",
      emaAligned: false,
      emaStack: "mixed",
      rsi14: 50,
      lastBos: "none",
      lastStructureKind: "none",
    };
  }
  const closes = bars.map((b) => b.close);
  const ema20 = computeLastEMA(closes, 20);
  const ema50 = computeLastEMA(closes, 50);
  const lastClose = closes[closes.length - 1];
  const rsiSeries = computeRSISeries(bars, 14);
  const rsi14 = Number((rsiSeries[rsiSeries.length - 1] ?? 50).toFixed(1));
  const { zones, breaks } = detectStructureAndZones(bars.slice(-120));
  const lastBreak = breaks[breaks.length - 1];
  const lastBos: "bullish" | "bearish" | "none" = lastBreak ? lastBreak.direction : "none";
  const lastStructureKind: "BOS" | "CHoCH" | "none" = lastBreak ? lastBreak.kind : "none";

  let nearestLevelPrice: number | undefined;
  let keyLevelProximityPct: number | undefined;
  if (zones.length > 0 && lastClose > 0) {
    let bestDist = Infinity;
    for (const z of zones) {
      const mid = (z.price_high + z.price_low) / 2;
      const dist = Math.abs(mid - lastClose) / lastClose;
      if (dist < bestDist) {
        bestDist = dist;
        nearestLevelPrice = mid;
        keyLevelProximityPct = Number((dist * 100).toFixed(2));
      }
    }
  }

  let score = 0;
  if (ema20 > ema50 && lastClose >= ema20) score += 2;
  else if (ema20 < ema50 && lastClose <= ema20) score -= 2;
  else if (ema20 > ema50) score += 1;
  else if (ema20 < ema50) score -= 1;

  if (lastBos === "bullish") score += 1;
  else if (lastBos === "bearish") score -= 1;

  if (rsi14 >= 54) score += 1;
  else if (rsi14 <= 46) score -= 1;

  const bias: "bullish" | "bearish" | "neutral" = score >= 2 ? "bullish" : score <= -2 ? "bearish" : "neutral";
  const emaAligned = (bias === "bullish" && ema20 > ema50) || (bias === "bearish" && ema20 < ema50);
  const emaStack: "bullish" | "bearish" | "mixed" =
    ema20 > ema50 && lastClose >= ema20
      ? "bullish"
      : ema20 < ema50 && lastClose <= ema20
        ? "bearish"
        : "mixed";
  return {
    timeframe,
    bias,
    emaAligned,
    emaStack,
    rsi14,
    lastBos,
    lastStructureKind,
    nearestLevelPrice,
    keyLevelProximityPct,
  };
}

function aggregateBars(bars: SimpleBar[], factor: number): SimpleBar[] {
  if (factor <= 1) return bars;
  const out: SimpleBar[] = [];
  for (let i = 0; i < bars.length; i += factor) {
    const chunk = bars.slice(i, i + factor);
    if (!chunk.length) continue;
    out.push({
      timestamp: chunk[0].timestamp,
      open: chunk[0].open,
      high: Math.max(...chunk.map((b) => b.high)),
      low: Math.min(...chunk.map((b) => b.low)),
      close: chunk[chunk.length - 1].close,
      volume: chunk.reduce((acc, b) => acc + (b.volume ?? 0), 0),
    });
  }
  return out;
}

export function synthesizeMtfSignals(baseTf: string, bars: SimpleBar[]): MtfTimeframeSignal[] {
  const specs: Array<{ tf: string; factor: number }> = [
    { tf: "15m", factor: 1 },
    { tf: "1h", factor: 2 },
    { tf: "4h", factor: 4 },
    { tf: "1d", factor: 6 },
  ];
  return specs.map((s) => {
    const sub = s.tf === baseTf ? bars : aggregateBars(bars, s.factor);
    return evaluateTimeframeSignal(s.tf, sub.length >= 15 ? sub : bars);
  });
}

/** Fetch & score 4-timeframe structural confluence (15m, 1h, 4h, 1d) client-side at $0 cost. */
export async function computeMtfConfluence(
  symbol: string,
  fetchBars: (sym: string, tf: string, limit: number) => Promise<SimpleBar[]>,
  timeframes: string[] = ["15m", "1h", "4h", "1d"]
): Promise<MtfTimeframeSignal[]> {
  const settled = await Promise.allSettled(
    timeframes.map(async (tf) => {
      const tfBars = await fetchBars(symbol, tf, 120);
      return evaluateTimeframeSignal(tf, tfBars);
    })
  );
  return settled.map((res, idx) =>
    res.status === "fulfilled"
      ? res.value
      : { timeframe: timeframes[idx], bias: "neutral", emaAligned: false, rsi14: 50, lastBos: "none" }
  );
}

function buildTradeSetup(
  bars: SimpleBar[],
  bias: "bullish" | "bearish" | "neutral",
  zones: AIZone[],
  invalidationPrice: number | null,
  targetHint?: { low: number; high: number } | null,
  symbol?: string
): AITradeSetup | null {
  if (bars.length < 5) return null;
  const lastBar = bars[bars.length - 1];
  const atr = computeATRSeries(bars, 14);
  const curAtr = atr[bars.length - 1] || lastBar.close * 0.01;
  const direction: "long" | "short" = bias === "bearish" ? "short" : "long";
  const stepMs = medianBarStepMs(bars);

  const freshBull = zones.find((z) => z.status === "fresh" && (z.type === "OB" || z.type === "FVG" || z.type === "SR") && z.price_high <= lastBar.close * 1.01);
  const freshBear = zones.find((z) => z.status === "fresh" && (z.type === "OB" || z.type === "FVG" || z.type === "SR") && z.price_low >= lastBar.close * 0.99);

  if (direction === "long") {
    const entry = lastBar.close;
    const rawSl = invalidationPrice && invalidationPrice < entry
      ? invalidationPrice
      : freshBull
        ? freshBull.price_low - curAtr * 0.35
        : entry - curAtr * 1.8;
    const risk = Math.max(curAtr * 0.5, entry - rawSl);
    const stopLoss = entry - risk;
    const hintLow = targetHint && targetHint.low > entry + curAtr * 0.25 ? targetHint.low : entry + risk * 1.8;
    const hintHigh = targetHint && targetHint.high > hintLow + curAtr * 0.2 ? targetHint.high : Math.max(hintLow + risk * 0.9, entry + risk * 3.0);
    const tp1 = Math.max(entry + risk * 1.15, hintLow);
    const tp2 = Math.max(tp1 + risk * 0.75, hintHigh);
    return {
      id: `setup-long-${lastBar.timestamp}`,
      direction: "long",
      entry,
      stopLoss,
      tp1,
      tp2,
      riskReward: Number(((tp1 - entry) / risk).toFixed(2)),
      timeStart: lastBar.timestamp,
      timeEnd: lastBar.timestamp + stepMs * 10,
      rationaleEn: `Long setup targeting ${formatAIPricePlain(tp1, symbol)} / ${formatAIPricePlain(tp2, symbol)} with invalidation stop below ${formatAIPricePlain(stopLoss, symbol)}.`,
      rationaleAr: `صفقة شراء مستهدفة ${formatAIPricePlain(tp1, symbol)} ثم ${formatAIPricePlain(tp2, symbol)} مع وقف خسارة أسفل ${formatAIPricePlain(stopLoss, symbol)}.`,
    };
  }

  const entry = lastBar.close;
  const rawSl = invalidationPrice && invalidationPrice > entry
    ? invalidationPrice
    : freshBear
      ? freshBear.price_high + curAtr * 0.35
      : entry + curAtr * 1.8;
  const risk = Math.max(curAtr * 0.5, rawSl - entry);
  const stopLoss = entry + risk;
  const hintHigh = targetHint && targetHint.high < entry - curAtr * 0.25 ? targetHint.high : entry - risk * 1.8;
  const hintLow = targetHint && targetHint.low < hintHigh - curAtr * 0.2 ? targetHint.low : Math.min(hintHigh - risk * 0.9, entry - risk * 3.0);
  const tp1 = Math.min(entry - risk * 1.15, hintHigh);
  const tp2 = Math.min(tp1 - risk * 0.75, hintLow);
  return {
    id: `setup-short-${lastBar.timestamp}`,
    direction: "short",
    entry,
    stopLoss,
    tp1,
    tp2,
    riskReward: Number(((entry - tp1) / risk).toFixed(2)),
    timeStart: lastBar.timestamp,
    timeEnd: lastBar.timestamp + stepMs * 10,
    rationaleEn: `Short setup targeting ${formatAIPricePlain(tp1, symbol)} / ${formatAIPricePlain(tp2, symbol)} with invalidation stop above ${formatAIPricePlain(stopLoss, symbol)}.`,
    rationaleAr: `صفقة بيع مستهدفة ${formatAIPricePlain(tp1, symbol)} ثم ${formatAIPricePlain(tp2, symbol)} مع وقف خسارة أعلى ${formatAIPricePlain(stopLoss, symbol)}.`,
  };
}

function buildHarmonicTradeSetup(
  bars: SimpleBar[],
  harmonic: AIHarmonicPattern,
  symbol: string
): AITradeSetup | null {
  if (bars.length === 0) return null;
  const lastBar = bars[bars.length - 1];
  const stepMs = medianBarStepMs(bars);
  const bull = harmonic.direction === "bullish";
  const entry = harmonic.status === "completed" ? lastBar.close : harmonic.prz.center;
  const sl = harmonic.invalidationPrice;
  const risk = Math.max(1e-6, bull ? entry - sl : sl - entry);
  if (!Number.isFinite(risk) || risk <= 0) return null;
  const tp1 = bull ? Math.max(harmonic.tp1, entry + risk * 1.1) : Math.min(harmonic.tp1, Math.max(1e-9, entry - risk * 1.1));
  const tp2 = bull ? Math.max(harmonic.tp2, tp1 + risk * 0.8) : Math.min(harmonic.tp2, Math.max(1e-9, tp1 - risk * 0.8));
  const reward = bull ? tp1 - entry : entry - tp1;
  return {
    id: `setup-harm-${harmonic.id}`,
    direction: bull ? "long" : "short",
    entry,
    stopLoss: sl,
    tp1,
    tp2,
    riskReward: Number(Math.max(0.5, reward / risk).toFixed(2)),
    timeStart: lastBar.timestamp,
    timeEnd: lastBar.timestamp + stepMs * 10,
    rationaleEn: `${harmonic.pattern} ${harmonic.status} ${harmonic.direction} setup targeting TP1 ${formatAIPricePlain(tp1, symbol)} (0.382 AD) and TP2 ${formatAIPricePlain(tp2, symbol)} (0.618 AD) with invalidation at ${formatAIPricePlain(sl, symbol)}.`,
    rationaleAr: `صفقة ${harmonic.patternAr} (${harmonic.direction === "bullish" ? "شراء" : "بيع"}) تستهدف TP1 عند ${formatAIPricePlain(tp1, symbol)} (0.382 AD) وTP2 عند ${formatAIPricePlain(tp2, symbol)} (0.618 AD) مع وقف خسارة عند ${formatAIPricePlain(sl, symbol)}.`,
  };
}

function wyckoffToZone(wyckoff: AIWyckoffAnalysis): AIZone {
  return {
    id: `wy-range-${wyckoff.timeStart}`,
    type: wyckoff.direction === "bullish" ? "DEMAND" : "SUPPLY",
    label: `Wyckoff ${wyckoff.schematic} (Phase ${wyckoff.phase})`,
    price_high: wyckoff.rangeHigh,
    price_low: wyckoff.rangeLow,
    time_start: wyckoff.timeStart,
    time_end: wyckoff.timeEnd,
    color: wyckoff.direction === "bullish" ? "#10b981" : "#f43f5e",
    status: "fresh",
    confidence: wyckoff.confidence,
    rationale: wyckoff.effortVsResultLabelEn,
  };
}

/**
 * Full zero-cost client structural + Elliott Wave + Harmonic + Phase 3B analyzer.
 * Accepts a single school or a multi-select list. Single school keeps strict isolation;
 * multi-school (2..15) derives the headline verdict strictly from the shared consensus.
 */
export function analyzeChartLocally(
  bars: SimpleBar[],
  schoolOrSchools: AISchool | readonly AISchool[],
  symbol: string,
  timeframe: string
): AIAnalysisPayload {
  const windowBars = bars.slice(-220);
  const selectedSchools = normalizeSelectedSchools(schoolOrSchools);
  const selectedSet = new Set<AISchool>(selectedSchools);
  const has = (s: AISchool) => selectedSet.has(s);
  const isMulti = selectedSchools.length > 1;
  const isAll = selectedSchools.length >= SELECTABLE_SCHOOLS.length;
  const school: AISchool = isMulti ? "confluence" : selectedSchools[0];
  const includeElliott = has("elliott");
  const includeHarmonic = has("harmonic");
  const includeStructure =
    has("ict") ||
    has("smc") ||
    has("sr") ||
    has("liquidity") ||
    has("mtf") ||
    has("regime");
  const includeFib = has("fibonacci") || has("ict");

  const { primary: rawPrimaryWave, alternate: rawAlternateWave } = includeElliott
    ? detectElliottWaves(windowBars, symbol)
    : { primary: null, alternate: null };
  const primaryWave = includeElliott ? rawPrimaryWave : null;
  const alternateWave = includeElliott ? rawAlternateWave : null;

  const { primary: rawPrimaryHarmonic, alternate: rawAlternateHarmonic, patterns: rawHarmonicPatterns } = includeHarmonic
    ? detectHarmonicPatterns(windowBars, symbol)
    : { primary: null, alternate: null, patterns: [] };
  const primaryHarmonic = includeHarmonic ? rawPrimaryHarmonic : null;
  const alternateHarmonic = includeHarmonic ? rawAlternateHarmonic : null;
  const harmonicPatterns = includeHarmonic ? rawHarmonicPatterns : [];

  const { zones: baseZones, breaks: rawBreaks, trend } = includeStructure
    ? detectStructureAndZones(windowBars)
    : {
        zones: [],
        breaks: [],
        trend: (windowBars[windowBars.length - 1]?.close >= windowBars[0]?.close
          ? "bullish"
          : "bearish") as "bullish" | "bearish",
      };

  const { levels: rawFibLevels, oteZone, trend: fibTrend } = includeFib
    ? computeFibLadder(windowBars)
    : { levels: [], oteZone: null, trend: trend };

  const wyckoff: AIWyckoffAnalysis | null =
    has("wyckoff") ? detectWyckoffStructure(windowBars, symbol) : null;
  const priceAction: AIPriceActionAnalysis | null =
    has("price_action") ? detectPriceActionAndSD(windowBars, symbol) : null;
  const liquidity: AILiquidityAnalysis | null =
    has("liquidity") ? detectLiquidityAndOrderFlow(windowBars, symbol) : null;
  const divergences: AIDivergenceSignal[] | undefined =
    has("divergence")
      ? detectDivergences(windowBars, symbol)
      : undefined;
  const volumeProfile: AIVolumeProfileAnalysis | null =
    has("volume_profile") ? computeVolumeProfile(windowBars, symbol) : null;
  const regime: AIRegimeAnalysis | null =
    has("regime") ? classifyMarketRegime(windowBars) : null;
  const gannCycles: AIGannCyclesAnalysis | null =
    has("gann_cycles") ? analyzeGannCycles(windowBars, symbol) : null;
  const mtfSignals: MtfTimeframeSignal[] | undefined =
    has("mtf") ? synthesizeMtfSignals(timeframe, windowBars) : undefined;

  // Filter zones strictly to the active school(s) so methods never mix unexpectedly
  let filteredZones: AIZone[] = [];
  if (isMulti && !isAll) {
    const pool: AIZone[] = [];
    if (wyckoff) pool.push(wyckoffToZone(wyckoff));
    if (priceAction) pool.push(...priceAction.zones);
    if (liquidity) pool.push(...liquidity.zones);
    if (has("ict")) {
      pool.push(
        ...(oteZone ? [oteZone] : []),
        ...baseZones.filter((z) => z.type === "FVG" || z.type === "OB" || z.type === "LIQ").slice(0, 4)
      );
    }
    if (has("smc")) {
      pool.push(
        ...baseZones
          .filter((z) => z.type === "OB" || z.type === "FVG" || z.type === "SUPPLY" || z.type === "DEMAND")
          .slice(0, 4)
      );
    }
    if (has("sr")) pool.push(...baseZones.filter((z) => z.type === "SR").slice(0, 4));
    if (has("mtf")) pool.push(...baseZones.slice(0, 3));
    const seen = new Set<string>();
    for (const z of pool) {
      const key = z.id ?? `${z.type}-${z.price_low}-${z.price_high}`;
      if (seen.has(key)) continue;
      seen.add(key);
      filteredZones.push(z);
    }
    filteredZones = filteredZones.slice(0, 10);
  } else if (
    school === "elliott" ||
    school === "harmonic" ||
    school === "patterns" ||
    school === "divergence" ||
    school === "volume_profile" ||
    school === "regime" ||
    school === "gann_cycles"
  ) {
    filteredZones = [];
  } else if (school === "wyckoff") {
    filteredZones = wyckoff
      ? [
          {
            id: `wy-range-${wyckoff.timeStart}`,
            type: wyckoff.direction === "bullish" ? "DEMAND" : "SUPPLY",
            label: `Wyckoff ${wyckoff.schematic} (Phase ${wyckoff.phase})`,
            price_high: wyckoff.rangeHigh,
            price_low: wyckoff.rangeLow,
            time_start: wyckoff.timeStart,
            time_end: wyckoff.timeEnd,
            color: wyckoff.direction === "bullish" ? "#10b981" : "#f43f5e",
            status: "fresh",
            confidence: wyckoff.confidence,
            rationale: wyckoff.effortVsResultLabelEn,
          },
        ]
      : [];
  } else if (school === "price_action") {
    filteredZones = priceAction ? priceAction.zones : [];
  } else if (school === "liquidity") {
    filteredZones = liquidity ? liquidity.zones : [];
  } else if (school === "ict") {
    filteredZones = [
      ...(oteZone ? [oteZone] : []),
      ...baseZones.filter((z) => z.type === "FVG" || z.type === "OB" || z.type === "LIQ"),
    ].slice(0, 4);
  } else if (school === "smc") {
    filteredZones = baseZones
      .filter((z) => z.type === "OB" || z.type === "FVG" || z.type === "SUPPLY" || z.type === "DEMAND")
      .slice(0, 4);
  } else if (school === "sr") {
    filteredZones = baseZones.filter((z) => z.type === "SR").slice(0, 4);
  } else if (school === "fibonacci") {
    // Keep chart clean: aiFibLevels already shades the 61.8%-78.6% Golden Pocket band
    filteredZones = [];
  } else {
    // Confluence ("All") or MTF: top 3 highest-conviction fresh structural zones
    filteredZones = baseZones.slice(0, 3);
  }

  const structureBreaks =
    has("ict") ||
    has("smc") ||
    has("liquidity") ||
    has("price_action") ||
    has("mtf") ||
    has("regime")
      ? rawBreaks
      : [];
  const fibLevels = has("fibonacci") || has("ict") ? rawFibLevels : [];

  const { chartPatterns, candleConfirmations } = detectPatternsAndCandles(windowBars, filteredZones);

  const waveBias = primaryWave ? (primaryWave.actionableBias ?? primaryWave.direction) : null;
  const consensus = runMultiSchoolConsensus(windowBars, symbol, timeframe, selectedSchools, {
    mtfSignals,
  });
  const harmonicBias = primaryHarmonic ? primaryHarmonic.direction : null;
  const topPattern = chartPatterns[0];
  const topDiv = divergences && divergences[0];
  const mtfBull = mtfSignals ? mtfSignals.filter((m) => m.bias === "bullish").length : 0;
  const mtfBear = mtfSignals ? mtfSignals.filter((m) => m.bias === "bearish").length : 0;

  const legacyBias: "bullish" | "bearish" | "neutral" =
    school === "elliott" && waveBias
      ? waveBias
      : school === "harmonic" && harmonicBias
        ? harmonicBias
        : school === "fibonacci"
          ? fibTrend
          : school === "wyckoff" && wyckoff
            ? wyckoff.direction
            : school === "patterns" && topPattern && topPattern.bias !== "neutral"
              ? topPattern.bias
              : school === "price_action" && priceAction
                ? priceAction.direction
                : school === "liquidity" && liquidity
                  ? liquidity.direction
                  : school === "divergence" && topDiv
                    ? topDiv.direction
                    : school === "volume_profile" && volumeProfile
                      ? volumeProfile.direction
                      : school === "mtf"
                        ? mtfBull > mtfBear
                          ? "bullish"
                          : mtfBear > mtfBull
                            ? "bearish"
                            : "neutral"
                        : school === "regime" && regime
                          ? regime.regime === "trending_up"
                            ? "bullish"
                            : regime.regime === "trending_down"
                              ? "bearish"
                              : "neutral"
                          : school === "gann_cycles" && gannCycles
                            ? gannCycles.direction
                                : trend;

  const bias: "bullish" | "bearish" | "neutral" = isMulti ? consensus.overallBias : legacyBias;

  const lastClose = windowBars[windowBars.length - 1]?.close ?? 0;
  const waveInv =
    waveBias === bias && primaryWave?.invalidationPrice != null
      ? primaryWave.invalidationPrice
      : null;
  const harmonicInv =
    school === "harmonic" && primaryHarmonic?.invalidationPrice != null
      ? primaryHarmonic.invalidationPrice
      : null;
  const schoolInv =
    school === "wyckoff" && wyckoff
      ? wyckoff.direction === "bullish"
        ? wyckoff.rangeLow * 0.994
        : wyckoff.rangeHigh * 1.006
      : school === "volume_profile" && volumeProfile
        ? bias === "bearish"
          ? volumeProfile.vah * 1.003
          : volumeProfile.val * 0.997
        : school === "patterns" && topPattern?.necklinePrice
          ? bias === "bullish"
            ? topPattern.necklinePrice * 0.988
            : topPattern.necklinePrice * 1.012
          : null;

  const opposingZone = filteredZones.find((z) =>
    bias === "bullish" ? z.price_low < lastClose : z.price_high > lastClose
  );
  const rawInv =
    harmonicInv ??
    waveInv ??
    schoolInv ??
    (opposingZone
      ? bias === "bullish"
        ? opposingZone.price_low * 0.996
        : opposingZone.price_high * 1.004
      : bias === "bullish"
        ? (windowBars[windowBars.length - 1]?.low ?? lastClose) * 0.985
        : (windowBars[windowBars.length - 1]?.high ?? lastClose) * 1.015);
  const invalidationPrice =
    harmonicInv != null
      ? harmonicInv
      : bias === "bullish" && rawInv >= lastClose && lastClose > 0
        ? lastClose * 0.982
        : bias === "bearish" && rawInv <= lastClose && lastClose > 0
          ? lastClose * 1.018
          : rawInv;

  const syncedPrimaryWave =
    primaryWave && waveBias === bias && Math.abs(invalidationPrice - primaryWave.invalidationPrice) > 1e-9
      ? {
          ...primaryWave,
          invalidationPrice,
          summaryEn: primaryWave.summaryEn
            .replace(/\(invalidation [^)]+\)/i, `(invalidation ${formatAIPricePlain(invalidationPrice, symbol)})`)
            .replace(/Invalidation at [\d.,]+/i, `Invalidation at ${formatAIPricePlain(invalidationPrice, symbol)}`),
          summaryAr: primaryWave.summaryAr
            .replace(/\(الإلغاء [^)]+\)/, `(الإلغاء ${formatAIPricePlain(invalidationPrice, symbol)})`)
            .replace(/الإلغاء عند [\d.,]+/, `الإلغاء عند ${formatAIPricePlain(invalidationPrice, symbol)}`),
        }
      : primaryWave;

  const patternTargetHint =
    school === "patterns" && topPattern?.targetPrice
      ? bias === "bullish"
        ? { low: topPattern.targetPrice * 0.99, high: topPattern.targetPrice }
        : { low: topPattern.targetPrice, high: topPattern.targetPrice * 1.01 }
      : null;
  const targetHint =
    syncedPrimaryWave && waveBias === bias
      ? syncedPrimaryWave.targetZone
      : patternTargetHint;
  const harmonicSetup =
    school === "harmonic" && primaryHarmonic
      ? buildHarmonicTradeSetup(windowBars, primaryHarmonic, symbol)
      : null;
  const tradeSetup =
    harmonicSetup ?? buildTradeSetup(windowBars, bias, filteredZones, invalidationPrice, targetHint, symbol);

  const legacyConfidence = Math.round(
    school === "harmonic" && primaryHarmonic
      ? primaryHarmonic.accuracyScore
      : school === "harmonic"
        ? 52
        : school === "elliott" && syncedPrimaryWave
          ? syncedPrimaryWave.confidence
          : school === "wyckoff" && wyckoff
            ? wyckoff.confidence
            : school === "patterns" && topPattern
              ? topPattern.confidence
              : school === "price_action" && priceAction
                ? priceAction.confidence
                : school === "liquidity" && liquidity
                  ? liquidity.confidence
                  : school === "divergence"
                    ? topDiv
                      ? topDiv.confidence
                      : 54
                    : school === "volume_profile" && volumeProfile
                      ? volumeProfile.confidence
                      : school === "mtf" && mtfSignals
                        ? Math.min(92, 54 + Math.max(mtfBull, mtfBear) * 9)
                        : school === "regime" && regime
                          ? regime.confidence
                          : school === "gann_cycles" && gannCycles
                            ? gannCycles.confidence
                                : structureBreaks.length > 0
                                  ? 74
                                  : filteredZones.length > 0 || fibLevels.length > 0
                                    ? 68
                                    : 58
  );

  const confidence = isMulti ? Math.round(consensus.agreementPct) : legacyConfidence;

  const freshCount = filteredZones.filter((z) => z.status === "fresh").length;
  const bosCount = structureBreaks.filter((b) => b.kind === "BOS").length;
  const chochCount = structureBreaks.filter((b) => b.kind === "CHoCH").length;

  let summaryEn = "";
  let summaryAr = "";
  const biasAr = bias === "bullish" ? "صاعد" : bias === "bearish" ? "هابط" : "محايد";

  if (school === "elliott") {
    summaryEn = syncedPrimaryWave
      ? `${symbol} (${timeframe}) Elliott Wave (${confidence}%): ${syncedPrimaryWave.summaryEn}`
      : `${symbol} (${timeframe}) Elliott Wave scan found no qualified 5-wave or ABC pattern yet (${bias.toUpperCase()} swing tilt).`;
    summaryAr = syncedPrimaryWave
      ? `تحليل موجات إليوت لـ ${symbol} (${timeframe}) (ثقة ${confidence}%): ${syncedPrimaryWave.summaryAr}`
      : `فحص موجات إليوت لـ ${symbol} (${timeframe}): لم يكتمل عدّ موجي مؤهل حتى الآن (ميل ${biasAr}).`;
  } else if (school === "harmonic") {
    summaryEn = primaryHarmonic
      ? `${symbol} (${timeframe}) Harmonic (${confidence}%): ${primaryHarmonic.summaryEn}`
      : `${symbol} (${timeframe}) Harmonic scan found no qualified XABCD, AB=CD, or 3-Drives pattern yet (${bias.toUpperCase()} swing tilt).`;
    summaryAr = primaryHarmonic
      ? `تحليل الهارمونيك لـ ${symbol} (${timeframe}) (دقة ${confidence}%): ${primaryHarmonic.summaryAr}`
      : `فحص الهارمونيك لـ ${symbol} (${timeframe}): لم يكتمل نموذج توافقي مؤهل حتى الآن (ميل ${biasAr}).`;
  } else if (school === "wyckoff") {
    summaryEn = wyckoff
      ? `${symbol} (${timeframe}) ${wyckoff.summaryEn}`
      : `${symbol} (${timeframe}) Wyckoff scan requires at least 24 bars to map Phases A–E.`;
    summaryAr = wyckoff
      ? `${symbol} (${timeframe}) ${wyckoff.summaryAr}`
      : `فحص وايكوف لـ ${symbol} (${timeframe}) يتطلب 24 شمعة على الأقل لرصد المراحل A–E.`;
  } else if (school === "patterns") {
    summaryEn = topPattern
      ? `${symbol} (${timeframe}) Classical Patterns (${confidence}%): Detected ${chartPatterns.map((p) => `${p.name} (${p.bias})`).join(", ")}${topPattern.targetPrice ? ` — target ${formatAIPricePlain(topPattern.targetPrice, symbol)}` : ""}.`
      : `${symbol} (${timeframe}) Classical Patterns scan: No qualified H&S, Flag, Pennant, Cup & Handle, Wedge or Triangle yet.`;
    summaryAr = topPattern
      ? `النماذج الكلاسيكية لـ ${symbol} (${timeframe}) (ثقة ${confidence}%): رصد ${chartPatterns.map((p) => `${p.nameAr}`).join("، ")}${topPattern.targetPrice ? ` — الهدف ${formatAIPricePlain(topPattern.targetPrice, symbol)}` : ""}.`
      : `فحص النماذج الكلاسيكية لـ ${symbol} (${timeframe}): لا يوجد نموذج مكتمل حالياً.`;
  } else if (school === "price_action") {
    summaryEn = `${symbol} (${timeframe}) ${priceAction?.summaryEn ?? "Price Action & S&D scan ready."}`;
    summaryAr = `${symbol} (${timeframe}) ${priceAction?.summaryAr ?? "تحليل البرايس أكشن والعرض والطلب جاهز."}`;
  } else if (school === "liquidity") {
    summaryEn = `${symbol} (${timeframe}) ${liquidity?.summaryEn ?? "Liquidity & Order Flow scan ready."}`;
    summaryAr = `${symbol} (${timeframe}) ${liquidity?.summaryAr ?? "تحليل السيولة وتدفق الأوامر جاهز."}`;
  } else if (school === "divergence") {
    const divCount = divergences?.length ?? 0;
    summaryEn = divCount > 0
      ? `${symbol} (${timeframe}) Divergence Scanner (${confidence}%): ${divCount} signal(s) — ${divergences!.slice(0, 2).map((d) => d.summaryEn).join(" ")}`
      : `${symbol} (${timeframe}) Divergence Scanner: No RSI, MACD, OBV, or Stochastic divergence detected in current swing window.`;
    summaryAr = divCount > 0
      ? `ماسح الدايفرجنس لـ ${symbol} (${timeframe}) (ثقة ${confidence}%): ${divCount} إشارة — ${divergences!.slice(0, 2).map((d) => d.summaryAr).join(" ")}`
      : `ماسح الدايفرجنس لـ ${symbol} (${timeframe}): لا يوجد انحراف مؤكد على RSI أو MACD أو OBV أو Stochastic حالياً.`;
  } else if (school === "volume_profile") {
    summaryEn = volumeProfile
      ? `${symbol} (${timeframe}) ${volumeProfile.summaryEn}`
      : `${symbol} (${timeframe}) Volume Profile requires at least 12 bars.`;
    summaryAr = volumeProfile
      ? `${symbol} (${timeframe}) ${volumeProfile.summaryAr}`
      : `بروفايل الحجم لـ ${symbol} (${timeframe}) يتطلب 12 شمعة على الأقل.`;
  } else if (school === "mtf") {
    summaryEn = `${symbol} (${timeframe}) MTF Confluence (${bias.toUpperCase()}, ${confidence}%): ${mtfBull} bullish / ${mtfBear} bearish across 15m–1D EMA stack, BOS/CHoCH, RSI & key level proximity.`;
    summaryAr = `توافق الأطر الزمنية لـ ${symbol} (${timeframe}) (${biasAr}، ثقة ${confidence}%): ${mtfBull} أطر صاعدة مقابل ${mtfBear} أطر هابطة عبر 15m–1D.`;
  } else if (school === "regime") {
    summaryEn = regime
      ? `${symbol} (${timeframe}) Market Regime: ${regime.labelEn} (ADX ${regime.adx14}, ATR ${regime.atrPercentile}%ile${regime.squeezeOn ? ", Squeeze ON" : ""}). Recommended: ${regime.recommendedSchool.toUpperCase()} — ${regime.recommendedReasonEn}`
      : `${symbol} (${timeframe}) Market Regime classifier ready.`;
    summaryAr = regime
      ? `نظام السوق لـ ${symbol} (${timeframe}): ${regime.labelAr} (ADX ${regime.adx14}، مئينية ATR ${regime.atrPercentile}%${regime.squeezeOn ? "، انضغاط نشط" : ""}). المدرسة الموصى بها: ${regime.recommendedSchool.toUpperCase()} — ${regime.recommendedReasonAr}`
      : `مصنف نظام السوق جاهز.`;
  } else if (school === "gann_cycles") {
    summaryEn = gannCycles
      ? `${symbol} (${timeframe}) ${gannCycles.summaryEn}`
      : `${symbol} (${timeframe}) Gann & Time Cycles requires at least 24 bars.`;
    summaryAr = gannCycles
      ? `${symbol} (${timeframe}) ${gannCycles.summaryAr}`
      : `تحليل جان والدورات الزمنية يتطلب 24 شمعة على الأقل.`;
  } else if (school === "ict") {
    summaryEn = `${symbol} (${timeframe}) ICT Liquidity & FVG (${confidence}%): ${bias.toUpperCase()} bias with ${freshCount} active FVG/OTE zones, ${bosCount} BOS and ${chochCount} CHoCH displacement shifts.`;
    summaryAr = `تحليل ICT للسيولة وفجوات السعر لـ ${symbol} (${timeframe}) (ثقة ${confidence}%): اتجاه ${biasAr} مع ${freshCount} فجوات FVG/OTE نشطة، ${bosCount} كسر هيكل BOS و${chochCount} تحول CHoCH.`;
  } else if (school === "smc") {
    summaryEn = `${symbol} (${timeframe}) Smart Money Structure (${confidence}%): ${bias.toUpperCase()} orderflow across ${freshCount} active Order Blocks, ${bosCount} BOS and ${chochCount} CHoCH structural breaks.`;
    summaryAr = `تحليل Smart Money (SMC) لـ ${symbol} (${timeframe}) (ثقة ${confidence}%): تدفق أوامر ${biasAr} مع ${freshCount} كتل أوامر نشطة، ${bosCount} BOS و${chochCount} CHoCH.`;
  } else if (school === "fibonacci") {
    const golden = fibLevels.filter((f) => f.isGolden);
    const gpText =
      golden.length === 2
        ? `${formatAIPricePlain(Math.min(golden[0].price, golden[1].price), symbol)}–${formatAIPricePlain(Math.max(golden[0].price, golden[1].price), symbol)}`
        : "61.8%–78.6%";
    summaryEn = `${symbol} (${timeframe}) Fibonacci Retracement (${confidence}%): ${bias.toUpperCase()} impulse swing with Golden Pocket (61.8%–78.6%) anchored at ${gpText}.`;
    summaryAr = `تحليل فيبوناتشي لـ ${symbol} (${timeframe}) (ثقة ${confidence}%): اتجاه ${biasAr} مع تمركز الجيب الذهبي (61.8%–78.6%) عند ${gpText}.`;
  } else if (school === "sr") {
    summaryEn = `${symbol} (${timeframe}) Support & Resistance (${confidence}%): ${bias.toUpperCase()} structure mapped across ${filteredZones.length} verified swing liquidity S/R levels.`;
    summaryAr = `تحليل الدعوم والمقاومات لـ ${symbol} (${timeframe}) (ثقة ${confidence}%): هيكل ${biasAr} يرتكز على ${filteredZones.length} مستويات دعم ومقاومة محققة.`;
  } else {
    const waveAligned = syncedPrimaryWave && waveBias === bias;
    summaryEn = syncedPrimaryWave && waveAligned
      ? `${symbol} (${timeframe}) Confluence (${bias.toUpperCase()}, ${confidence}%): ${syncedPrimaryWave.summaryEn} Supported by ${freshCount} fresh zones, ${bosCount} BOS and ${chochCount} CHoCH breaks.`
      : syncedPrimaryWave
        ? `${symbol} (${timeframe}) Confluence (${bias.toUpperCase()}, ${confidence}%): Dominant structure favors ${bias.toUpperCase()} across ${freshCount} fresh zones, ${bosCount} BOS and ${chochCount} CHoCH breaks (wave alt: ${syncedPrimaryWave.activeWave} @ ${syncedPrimaryWave.confidence}%).`
        : `${symbol} (${timeframe}) Confluence (${bias.toUpperCase()}, ${confidence}%): ${freshCount} active zones, ${bosCount} BOS and ${chochCount} CHoCH structural shifts.`;
    summaryAr = syncedPrimaryWave && waveAligned
      ? `التحليل الشامل لـ ${symbol} (${timeframe}) (${biasAr}، ثقة ${confidence}%): ${syncedPrimaryWave.summaryAr} مع ${freshCount} مناطق سيولة نشطة، ${bosCount} BOS و${chochCount} CHoCH.`
      : syncedPrimaryWave
        ? `التحليل الشامل لـ ${symbol} (${timeframe}) (${biasAr}، ثقة ${confidence}%): يرجح الهيكل العام الاتجاه الـ ${biasAr} عبر ${freshCount} مناطق نشطة، ${bosCount} BOS و${chochCount} CHoCH (عد موجي بديل: ${syncedPrimaryWave.activeWave}).`
        : `التحليل الشامل لـ ${symbol} (${timeframe}) (${biasAr}، ثقة ${confidence}%): ${freshCount} مناطق سيولة نشطة مع ${bosCount} BOS و${chochCount} CHoCH.`;
  }

  if (isMulti) {
    const vs = consensus.verdictStatus ?? bias;
    const verdictEn = vs === "mixed" ? "MIXED" : bias.toUpperCase();
    const verdictAr = vs === "mixed" ? "متباين" : biasAr;
    const nVotes = consensus.votes.length;
    const lead = consensus.overallBias === "bearish" ? consensus.bearishCount : consensus.overallBias === "bullish" ? consensus.bullishCount : Math.max(consensus.bullishCount, consensus.bearishCount);
    summaryEn = `${symbol} (${timeframe}) ${nVotes}-school consensus (${verdictEn}, ${confidence}%): ${lead}/${nVotes} schools ${consensus.overallBias === "neutral" ? "lead" : consensus.overallBias} (${consensus.bullishCount} bullish / ${consensus.bearishCount} bearish / ${consensus.neutralCount} neutral).${consensus.counterTrendWarning ? ` ${consensus.counterTrendWarning.en}.` : ""}`;
    summaryAr = `إجماع ${nVotes} مدارس لـ ${symbol} (${timeframe}) (${verdictAr}، ثقة ${confidence}%): ${lead}/${nVotes} مدارس ${biasAr} (${consensus.bullishCount} صاعدة / ${consensus.bearishCount} هابطة / ${consensus.neutralCount} محايدة).${consensus.counterTrendWarning ? ` ${consensus.counterTrendWarning.ar}.` : ""}`;
  }

  const lastPrice = windowBars[windowBars.length - 1]?.close ?? 0;
  const atrSeries = computeATRSeries(windowBars, 14);
  const curAtr = atrSeries[atrSeries.length - 1] ?? Math.max(1e-6, lastPrice * 0.01);
  const atrPct = lastPrice > 0 ? (curAtr / lastPrice) * 100 : 1.0;

  const legacyBullProb =
    bias === "bullish"
      ? Math.max(54, Math.min(82, confidence))
      : bias === "bearish"
        ? Math.max(18, Math.min(46, 100 - confidence))
        : 50;
  const multiW = consensus.bullishWeightPct + consensus.bearishWeightPct;
  const multiBullProb = multiW > 0 ? Math.max(5, Math.min(95, Math.round((consensus.bullishWeightPct / multiW) * 100))) : 50;
  const bullProb = isMulti ? multiBullProb : legacyBullProb;
  const bearProb = 100 - bullProb;
  const upTarget =
    bias === "bullish" && tradeSetup
      ? tradeSetup.tp1
      : lastPrice + curAtr * 2.2;
  const downTarget =
    bias === "bearish" && tradeSetup
      ? tradeSetup.tp1
      : Math.max(1e-6, lastPrice - curAtr * 2.2);
  const bullInv =
    invalidationPrice && invalidationPrice < lastPrice
      ? invalidationPrice
      : Math.max(1e-6, lastPrice - curAtr * 1.4);
  const bearInv =
    invalidationPrice && invalidationPrice > lastPrice
      ? invalidationPrice
      : lastPrice + curAtr * 1.4;

  const bullScenario: AIScenarioCase | null =
    lastPrice > 0
      ? {
          probability: bullProb,
          conditionEn: `Hold above ${formatAIPricePlain(bullInv, symbol)} and reclaim ${formatAIPricePlain(lastPrice + curAtr * 0.45, symbol)} toward ${formatAIPricePlain(upTarget, symbol)}.`,
          conditionAr: `الثبات أعلى ${formatAIPricePlain(bullInv, symbol)} واستعادة ${formatAIPricePlain(lastPrice + curAtr * 0.45, symbol)} نحو ${formatAIPricePlain(upTarget, symbol)}.`,
          targetPrice: upTarget,
          invalidationPrice: bullInv,
        }
      : null;

  const bearScenario: AIScenarioCase | null =
    lastPrice > 0
      ? {
          probability: bearProb,
          conditionEn: `Lose ${formatAIPricePlain(bullInv, symbol)} and reject under ${formatAIPricePlain(bearInv, symbol)} toward ${formatAIPricePlain(downTarget, symbol)}.`,
          conditionAr: `كسر ${formatAIPricePlain(bullInv, symbol)} مع ثبات أسفل ${formatAIPricePlain(bearInv, symbol)} نحو ${formatAIPricePlain(downTarget, symbol)}.`,
          targetPrice: downTarget,
          invalidationPrice: bearInv,
        }
      : null;

  const levelPool: number[] = [];
  if (invalidationPrice) levelPool.push(invalidationPrice);
  if (tradeSetup) {
    levelPool.push(tradeSetup.entry, tradeSetup.tp1);
  }
  const gp618 = fibLevels.find((f) => f.ratio === 0.618)?.price;
  if (gp618) levelPool.push(gp618);
  if (volumeProfile) {
    levelPool.push(volumeProfile.poc, volumeProfile.vah, volumeProfile.val);
  }
  if (gannCycles) {
    for (const sq of gannCycles.squareOf9Levels.slice(0, 3)) levelPool.push(sq.price);
  }
  if (liquidity) {
    levelPool.push(liquidity.equilibrium.eq50);
  }
  for (const z of filteredZones.slice(0, 2)) {
    levelPool.push(z.price_low, z.price_high);
  }
  const keyLevels = Array.from(new Set(levelPool.filter((n) => Number.isFinite(n) && n > 0))).slice(0, 6);
  const waveConflictPenalty = syncedPrimaryWave && waveBias !== bias ? 18 : 0;
  const riskScore = Math.max(
    15,
    Math.min(92, Math.round(atrPct * 12 + waveConflictPenalty + (bias === "neutral" ? 20 : 12)))
  );

  return {
    id: `local-${Date.now()}`,
    symbol,
    timeframe,
    school,
    selectedSchools,
    consensus,
    verdictStatus: isMulti ? (consensus.verdictStatus ?? bias) : bias,
    bias,
    confidence,
    summaryAr,
    summaryEn,
    zones: filteredZones,
    primaryWave: syncedPrimaryWave,
    alternateWave,
    primaryHarmonic,
    alternateHarmonic,
    harmonicPatterns,
    wyckoff,
    priceAction,
    liquidity,
    divergences,
    volumeProfile,
    regime,
    gannCycles,
    mtfSignals,
    structureBreaks,
    fibLevels,
    tradeSetup,
    invalidationPrice,
    bullScenario,
    bearScenario,
    keyLevels,
    riskScore,
    chartPatterns,
    candleConfirmations,
    source: "local",
    createdAt: new Date().toISOString(),
  };
}

/** Answer contextual Q&A queries instantaneously at $0 from the computed analysis. */
export function answerLocalQuestion(
  query: string,
  analysis: AIAnalysisPayload | null,
  bars: SimpleBar[],
  locale: "ar" | "en"
): string {
  const tx = (ar: string, en: string) => (locale === "ar" ? ar : en);
  if (!analysis || bars.length === 0) {
    return tx("شغّل التحليل الذكي أولاً لقراءة الموجات والمناطق.", "Run the chart AI scan first to inspect live waves and zones.");
  }
  const q = query.toLowerCase();
  const lastClose = bars[bars.length - 1].close;

  if (
    analysis.consensus &&
    (q.includes("consensus") || q.includes("conflict") || q.includes("verdict") || q.includes("overall") || q.includes("agree") || q.includes("إجماع") || q.includes("اجماع") || q.includes("تضارب") || q.includes("تعارض"))
  ) {
    const c = analysis.consensus;
    const status = c.verdictStatus ?? c.overallBias;
    const conflictsEn = c.conflicts.length > 0 ? ` Conflicts: ${c.conflicts.map((x) => x.titleEn).join(" | ")}.` : "";
    const conflictsAr = c.conflicts.length > 0 ? ` التضارب: ${c.conflicts.map((x) => x.titleAr).join(" | ")}.` : "";
    return tx(
      `إجماع ${c.votes.length} مدرسة: ${status === "mixed" ? "متباين" : c.overallBias === "bullish" ? "صاعد" : c.overallBias === "bearish" ? "هابط" : "محايد"} (${c.agreementPct}%) — ${c.bullishCount} صاعدة / ${c.bearishCount} هابطة / ${c.neutralCount} محايدة.${conflictsAr}${c.counterTrendWarning ? ` ${c.counterTrendWarning.ar}.` : ""}`,
      `${c.votes.length}-school consensus: ${status === "mixed" ? "MIXED" : c.overallBias.toUpperCase()} (${c.agreementPct}%) — ${c.bullishCount} bullish / ${c.bearishCount} bearish / ${c.neutralCount} neutral.${conflictsEn}${c.counterTrendWarning ? ` ${c.counterTrendWarning.en}.` : ""}`
    );
  }

  if (q.includes("wyckoff") || q.includes("spring") || q.includes("utad") || q.includes("وايكوف") || q.includes("تجميع") || q.includes("تصريف")) {
    const wy = analysis.wyckoff;
    if (wy) {
      return tx(
        `${wy.summaryAr} (${wy.effortVsResultLabelAr})`,
        `${wy.summaryEn} (${wy.effortVsResultLabelEn})`
      );
    }
  }

  if (q.includes("quasimodo") || q.includes("qml") || q.includes("rbr") || q.includes("dbd") || q.includes("fakey") || q.includes("inside bar") || q.includes("كوازيمودو") || q.includes("عرض") || q.includes("طلب")) {
    const pa = analysis.priceAction;
    if (pa) {
      return tx(pa.summaryAr, pa.summaryEn);
    }
  }

  if (q.includes("eqh") || q.includes("eql") || q.includes("sweep") || q.includes("ifvg") || q.includes("breaker") || q.includes("mitigation") || q.includes("premium") || q.includes("discount") || q.includes("سيولة") || q.includes("سحب")) {
    const liq = analysis.liquidity;
    if (liq) {
      return tx(liq.summaryAr, liq.summaryEn);
    }
  }

  if (q.includes("diverg") || q.includes("obv") || q.includes("stoch") || q.includes("دايفرجنس") || q.includes("انحراف")) {
    const divs = analysis.divergences ?? [];
    if (divs.length > 0) {
      return divs.slice(0, 3).map((d) => tx(d.summaryAr, d.summaryEn)).join(" | ");
    }
    return tx("لا توجد إشارات دايفرجنس نشطة في النطاق الحالي.", "No active divergence signals in the current window.");
  }

  if (q.includes("poc") || q.includes("npoc") || q.includes("vah") || /\bval\b/.test(q) || q.includes("vwap") || q.includes("volume profile") || q.includes("بروفايل") || q.includes("حجم")) {
    const vp = analysis.volumeProfile;
    if (vp) {
      return tx(vp.summaryAr, vp.summaryEn);
    }
  }

  if (q.includes("regime") || q.includes("adx") || q.includes("squeeze") || q.includes("recommend") || q.includes("نظام") || q.includes("انضغاط") || q.includes("توصية")) {
    const rg = analysis.regime;
    if (rg) {
      return tx(
        `نظام السوق: ${rg.labelAr} (ADX ${rg.adx14}، مئينية ATR ${rg.atrPercentile}%). الموصى به: ${rg.recommendedSchool.toUpperCase()} — ${rg.recommendedReasonAr}`,
        `Market Regime: ${rg.labelEn} (ADX ${rg.adx14}, ATR ${rg.atrPercentile}%ile). Recommended school: ${rg.recommendedSchool.toUpperCase()} — ${rg.recommendedReasonEn}`
      );
    }
  }

  if (q.includes("gann") || q.includes("cycle") || q.includes("square") || q.includes("جان") || q.includes("دور") || q.includes("مربع")) {
    const gc = analysis.gannCycles;
    if (gc) {
      return tx(gc.summaryAr, gc.summaryEn);
    }
  }

  if (q.includes("invalid") || q.includes("إلغاء") || q.includes("stop") || q.includes("وقف")) {
    const inv = analysis.invalidationPrice;
    if (!inv) return tx("لا يوجد مستوى إلغاء محدد حالياً.", "No structural invalidation level active.");
    const dist = (((inv - lastClose) / lastClose) * 100).toFixed(2);
    return tx(
      `مستوى الإلغاء الهيكلي عند ${formatAIPricePlain(inv, analysis.symbol)} (${dist}% عن السعر الحالي ${formatAIPricePlain(lastClose, analysis.symbol)}). كسر هذا السعر يُبطل العدّ الموجي الأساسي.`,
      `Structural invalidation sits at ${formatAIPricePlain(inv, analysis.symbol)} (${dist}% from current price ${formatAIPricePlain(lastClose, analysis.symbol)}). A breach invalidates the primary wave count.`
    );
  }

  if (q.includes("bull") || q.includes("bear") || q.includes("صعود") || q.includes("هبوط")) {
    const bull = analysis.bullScenario;
    const bear = analysis.bearScenario;
    if (bull && bear) {
      return tx(
        `السيناريو الصاعد (${bull.probability}%): ${bull.conditionAr}\nالسيناريو الهابط (${bear.probability}%): ${bear.conditionAr}`,
        `Bull case (${bull.probability}%): ${bull.conditionEn}\nBear case (${bear.probability}%): ${bear.conditionEn}`
      );
    }
  }

  if (q.includes("pattern") || q.includes("candle") || q.includes("نموذج") || q.includes("شموع")) {
    const pats = (analysis.chartPatterns ?? []).map((p) => `${tx(p.nameAr, p.name)} (${p.bias})`).join(" | ");
    const cands = (analysis.candleConfirmations ?? [])
      .map((c) => `${tx(c.nameAr, c.nameEn)} @ ${formatAIPricePlain(c.price, analysis.symbol)}`)
      .join(" | ");
    if (pats || cands) {
      return tx(
        `${pats ? `النماذج الهندسية: ${pats}` : ""}${pats && cands ? " — " : ""}${cands ? `تأكيدات الشموع: ${cands}` : ""}`,
        `${pats ? `Chart patterns: ${pats}` : ""}${pats && cands ? " — " : ""}${cands ? `Candle confirmations: ${cands}` : ""}`
      );
    }
  }

  if (q.includes("fvg") || q.includes("ote") || q.includes("فجوة") || q.includes("order block") || q.includes("كتل") || q.includes("support") || q.includes("resistance") || q.includes("دعم") || q.includes("مقاوم")) {
    const zones = analysis.zones;
    if (!zones.length) {
      return tx("لا توجد مناطق محددة في المدرسة المختارة حالياً.", "No zones are active for the currently selected school.");
    }
    const list = zones
      .slice(0, 3)
      .map((z) => `[${z.type}] ${z.label}: ${formatAIPricePlain(z.price_low, analysis.symbol)}–${formatAIPricePlain(z.price_high, analysis.symbol)}`)
      .join(" | ");
    return tx(`أهم المناطق في هذا التحليل: ${list}`, `Key zones in this scan: ${list}`);
  }

  if (q.includes("bos") || q.includes("choch") || q.includes("structure") || q.includes("كسر") || q.includes("هيكل")) {
    const brks = analysis.structureBreaks;
    if (!brks.length) {
      return tx("لم يُسجّل كسر هيكل BOS/CHoCH ضمن النطاق الحالي.", "No recent BOS/CHoCH structural shifts recorded in this window.");
    }
    const recent = brks.slice(-3).map((b) => `${b.kind} (${b.direction}) @ ${formatAIPricePlain(b.price, analysis.symbol)}`).join(" | ");
    return tx(`أحدث تحولات الهيكل: ${recent}`, `Recent structural shifts: ${recent}`);
  }

  if (q.includes("fib") || q.includes("golden") || q.includes("فيبو") || q.includes("ذهبي")) {
    const golden = analysis.fibLevels.filter((f) => f.isGolden);
    if (!golden.length) {
      return tx("مستويات فيبوناتشي غير مفعلة لهذه المدرسة.", "Fibonacci levels are not active for this school.");
    }
    const txt = golden.map((f) => `${f.label}: ${formatAIPricePlain(f.price, analysis.symbol)}`).join(" | ");
    return tx(`منطقة الجيب الذهبي (Golden Pocket): ${txt}`, `Golden Pocket levels: ${txt}`);
  }

  if (
    q.includes("harmonic") ||
    q.includes("prz") ||
    q.includes("gartley") ||
    q.includes("bat") ||
    q.includes("butterfly") ||
    q.includes("crab") ||
    q.includes("cypher") ||
    q.includes("shark") ||
    q.includes("5-0") ||
    q.includes("abcd") ||
    q.includes("drives") ||
    q.includes("هارمونيك") ||
    q.includes("توافق") ||
    q.includes("منطقة الانعكاس")
  ) {
    const h = analysis.primaryHarmonic;
    if (!h) {
      return tx(
        "لا يوجد نموذج هارمونيك مؤهل في هذا التحليل حالياً.",
        "No qualified harmonic pattern is active in this scan."
      );
    }
    const ratiosStr = h.ratios.map((r) => `${r.leg} ${r.actual.toFixed(3)}`).join(" | ");
    return tx(
      `${h.patternAr} (${h.status === "forming" ? "قيد التكوّن" : "مكتمل"}، دقة ${h.accuracyScore}%): ${ratiosStr}. منطقة PRZ عند ${formatAIPricePlain(h.prz.low, analysis.symbol)}–${formatAIPricePlain(h.prz.high, analysis.symbol)}، TP1 ${formatAIPricePlain(h.tp1, analysis.symbol)}، TP2 ${formatAIPricePlain(h.tp2, analysis.symbol)}. التأكيد: ${h.confirmation.summaryAr}.`,
      `${h.direction.toUpperCase()} ${h.pattern} (${h.status}, ${h.accuracyScore}%): ${ratiosStr}. PRZ ${formatAIPricePlain(h.prz.low, analysis.symbol)}–${formatAIPricePlain(h.prz.high, analysis.symbol)}, TP1 ${formatAIPricePlain(h.tp1, analysis.symbol)} (0.382 AD), TP2 ${formatAIPricePlain(h.tp2, analysis.symbol)} (0.618 AD). Confirmation: ${h.confirmation.summaryEn}.`
    );
  }

  if (q.includes("wave") || q.includes("target") || q.includes("موج") || q.includes("هدف")) {
    const w = analysis.primaryWave;
    if (!w) {
      const h = analysis.primaryHarmonic;
      if (h) {
        return tx(
          `أهداف نموذج ${h.patternAr}: TP1 عند ${formatAIPricePlain(h.tp1, analysis.symbol)} (0.382 AD) وTP2 عند ${formatAIPricePlain(h.tp2, analysis.symbol)} (0.618 AD) مع منطقة PRZ عند ${formatAIPricePlain(h.prz.low, analysis.symbol)}–${formatAIPricePlain(h.prz.high, analysis.symbol)}.`,
          `${h.pattern} harmonic targets: TP1 at ${formatAIPricePlain(h.tp1, analysis.symbol)} (0.382 AD) and TP2 at ${formatAIPricePlain(h.tp2, analysis.symbol)} (0.618 AD), PRZ ${formatAIPricePlain(h.prz.low, analysis.symbol)}–${formatAIPricePlain(h.prz.high, analysis.symbol)}.`
        );
      }
      const setup = analysis.tradeSetup;
      return setup
        ? tx(`الأهداف الهيكلية عند ${formatAIPricePlain(setup.tp1, analysis.symbol)} و${formatAIPricePlain(setup.tp2, analysis.symbol)}.`, `Structural targets sit at ${formatAIPricePlain(setup.tp1, analysis.symbol)} and ${formatAIPricePlain(setup.tp2, analysis.symbol)}.`)
        : tx("لم يكتمل عد موجي واضح على الإطار الحالي.", "No complete Elliott impulse confirmed on this window yet.");
    }
    return tx(
      `العد الأساسي (${w.degree} - ${w.activeWave}): ${w.summaryAr} (${w.cardinalRules.filter((r) => r.passed).length}/${w.cardinalRules.length} قواعد أساسية محققة).`,
      `Primary count (${w.degree} — ${w.activeWave}): ${w.summaryEn} (${w.cardinalRules.filter((r) => r.passed).length}/${w.cardinalRules.length} cardinal rules passed).`
    );
  }

  if (q.includes("alt") || q.includes("بديل") || q.includes("scenario")) {
    const alt = analysis.alternateWave;
    return alt
      ? tx(
          `السيناريو البديل (${alt.degree}, ثقة ${alt.confidence}%): ${alt.summaryAr}`,
          `Alternate count (${alt.degree}, ${alt.confidence}% confidence): ${alt.summaryEn}`
        )
      : tx("لا يوجد سيناريو بديل بارز خلاف العد الأساسي.", "No secondary wave count scored cleanly against the primary count.");
  }

  if (q.includes("entry") || q.includes("setup") || q.includes("r:r") || q.includes("دخول") || q.includes("صفقة")) {
    const s = analysis.tradeSetup;
    if (!s) return tx("لا توجد صفقة جاهزة حالياً.", "No active setup computed.");
    return tx(
      `${s.rationaleAr} (نسبة العائد للمخاطرة 1:${s.riskReward}).`,
      `${s.rationaleEn} (Risk/Reward 1:${s.riskReward}).`
    );
  }

  const freshZones = analysis.zones.filter((z) => z.status === "fresh").slice(0, 3);
  const zoneText = freshZones
    .map((z) => `${z.label} (${formatAIPricePlain(z.price_low, analysis.symbol)}–${formatAIPricePlain(z.price_high, analysis.symbol)})`)
    .join(" | ");
  return tx(
    `${analysis.summaryAr}${zoneText ? `\nأبرز المناطق النشطة: ${zoneText}` : ""}`,
    `${analysis.summaryEn}${zoneText ? `\nTop fresh zones: ${zoneText}` : ""}`
  );
}
