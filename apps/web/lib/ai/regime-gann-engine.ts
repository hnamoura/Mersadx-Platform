import {
  computeATRSeries,
  extractZigZagPivots,
  medianBarStepMs,
  type SimpleBar,
} from "./elliott-engine";
import { formatAIPricePlain } from "./format";
import type {
  AIGannCyclesAnalysis,
  AIGannFibTimeZone,
  AIGannSquareLevel,
  AIRegimeAnalysis,
} from "./types";

function computeADX(
  bars: SimpleBar[],
  period = 14
): { adx: number; plusDi: number; minusDi: number } {
  const n = bars.length;
  if (n < period + 2) return { adx: 20, plusDi: 20, minusDi: 20 };

  const trArr = new Array<number>(n).fill(0);
  const pdm = new Array<number>(n).fill(0);
  const mdm = new Array<number>(n).fill(0);

  for (let i = 1; i < n; i++) {
    const upMove = bars[i].high - bars[i - 1].high;
    const downMove = bars[i - 1].low - bars[i].low;
    pdm[i] = upMove > downMove && upMove > 0 ? upMove : 0;
    mdm[i] = downMove > upMove && downMove > 0 ? downMove : 0;
    trArr[i] = Math.max(
      bars[i].high - bars[i].low,
      Math.abs(bars[i].high - bars[i - 1].close),
      Math.abs(bars[i].low - bars[i - 1].close)
    );
  }

  let sTr = 0;
  let sPdm = 0;
  let sMdm = 0;
  for (let i = 1; i <= period; i++) {
    sTr += trArr[i];
    sPdm += pdm[i];
    sMdm += mdm[i];
  }

  const dxList: number[] = [];
  let lastPlusDi = 20;
  let lastMinusDi = 20;
  for (let i = period; i < n; i++) {
    if (i > period) {
      sTr = sTr - sTr / period + trArr[i];
      sPdm = sPdm - sPdm / period + pdm[i];
      sMdm = sMdm - sMdm / period + mdm[i];
    }
    const pdi = sTr > 1e-12 ? (100 * sPdm) / sTr : 0;
    const mdi = sTr > 1e-12 ? (100 * sMdm) / sTr : 0;
    lastPlusDi = pdi;
    lastMinusDi = mdi;
    const denom = pdi + mdi;
    dxList.push(denom > 1e-12 ? (100 * Math.abs(pdi - mdi)) / denom : 0);
  }

  if (dxList.length === 0) return { adx: 20, plusDi: lastPlusDi, minusDi: lastMinusDi };
  let adx = dxList.slice(0, Math.min(period, dxList.length)).reduce((a, b) => a + b, 0) / Math.min(period, dxList.length);
  for (let i = period; i < dxList.length; i++) {
    adx = (adx * (period - 1) + dxList[i]) / period;
  }
  return {
    adx: Number(adx.toFixed(1)),
    plusDi: Number(lastPlusDi.toFixed(1)),
    minusDi: Number(lastMinusDi.toFixed(1)),
  };
}

/**
 * Local $0 Market Regime Classifier:
 * Combines ADX(14), Bollinger Band vs Keltner Channel Squeeze, and ATR percentile
 * to classify Trending Up / Trending Down / Ranging / Volatility Squeeze
 * and recommend the optimal MersadX analysis school.
 */
export function classifyMarketRegime(bars: SimpleBar[]): AIRegimeAnalysis {
  const n = bars.length;
  if (n < 22) {
    return {
      regime: "ranging",
      labelEn: "Ranging / Equilibrium",
      labelAr: "تذبذب عرضي",
      adx14: 18,
      plusDi: 20,
      minusDi: 20,
      atrPercentile: 50,
      bbWidthPct: 2,
      squeezeOn: false,
      recommendedSchool: "sr",
      recommendedReasonEn: "Use Support/Resistance or Volume Profile during consolidation.",
      recommendedReasonAr: "يفضّل استخدام الدعوم والمقاومات أو بروفايل الحجم أثناء التذبذب.",
      confidence: 55,
    };
  }

  const { adx, plusDi, minusDi } = computeADX(bars, 14);
  const atr = computeATRSeries(bars, 14);
  const curAtr = atr[n - 1] || bars[n - 1].close * 0.01;
  const atrSample = atr.slice(Math.max(0, n - 100));
  const belowCount = atrSample.filter((v) => v <= curAtr).length;
  const atrPercentile = Math.round((belowCount / Math.max(1, atrSample.length)) * 100);

  // Bollinger Bands (20, 2.0) vs Keltner Channel (20, 1.5 * ATR)
  const len = 20;
  const tail = bars.slice(-len);
  const sma = tail.reduce((acc, b) => acc + b.close, 0) / len;
  const variance = tail.reduce((acc, b) => acc + (b.close - sma) ** 2, 0) / len;
  const sd = Math.sqrt(variance);
  const bbUpper = sma + 2.0 * sd;
  const bbLower = sma - 2.0 * sd;
  const kcUpper = sma + 1.5 * curAtr;
  const kcLower = sma - 1.5 * curAtr;
  const squeezeOn = bbUpper < kcUpper && bbLower > kcLower;
  const bbWidthPct = Number((sma > 1e-9 ? ((bbUpper - bbLower) / sma) * 100 : 0).toFixed(2));

  const slope = bars[n - 1].close - bars[Math.max(0, n - 15)].close;

  if (squeezeOn || (atrPercentile <= 22 && adx < 22)) {
    return {
      regime: "volatility_squeeze",
      labelEn: "Volatility Squeeze",
      labelAr: "انضغاط سعري (Squeeze)",
      adx14: adx,
      plusDi,
      minusDi,
      atrPercentile,
      bbWidthPct,
      squeezeOn: true,
      recommendedSchool: "patterns",
      recommendedReasonEn: "Tight BB/Keltner compression precedes explosive breakout — use Classical Patterns or Wyckoff.",
      recommendedReasonAr: "انضغاط البولنجر داخل كيلتنر يسبق انفجاراً سعرياً — استخدم النماذج الكلاسيكية أو وايكوف.",
      confidence: 80,
    };
  }

  if (adx >= 23 && (plusDi > minusDi || slope > 0) && slope >= 0) {
    return {
      regime: "trending_up",
      labelEn: "Trending Up",
      labelAr: "اتجاه صاعد",
      adx14: adx,
      plusDi,
      minusDi,
      atrPercentile,
      bbWidthPct,
      squeezeOn: false,
      recommendedSchool: "elliott",
      recommendedReasonEn: "Strong bullish trend (ADX >= 23, +DI > -DI) — Elliott Wave, SMC, or MTF Confluence fit best.",
      recommendedReasonAr: "اتجاه صاعد واضح (ADX >= 23) — موجات إليوت أو SMC أو توافق الأطر هي الأنسب.",
      confidence: Math.min(92, Math.round(62 + (adx - 20) * 1.1)),
    };
  }

  if (adx >= 23 && (minusDi > plusDi || slope < 0) && slope <= 0) {
    return {
      regime: "trending_down",
      labelEn: "Trending Down",
      labelAr: "اتجاه هابط",
      adx14: adx,
      plusDi,
      minusDi,
      atrPercentile,
      bbWidthPct,
      squeezeOn: false,
      recommendedSchool: "smc",
      recommendedReasonEn: "Strong bearish trend (ADX >= 23, -DI > +DI) — SMC, ICT, or Price Action S&D supply zones fit best.",
      recommendedReasonAr: "اتجاه هابط واضح (ADX >= 23) — مدارس SMC وICT ومناطق العرض هي الأنسب.",
      confidence: Math.min(92, Math.round(62 + (adx - 20) * 1.1)),
    };
  }

  return {
    regime: "ranging",
    labelEn: "Ranging / Mean Reversion",
    labelAr: "نطاق عرضي (Ranging)",
    adx14: adx,
    plusDi,
    minusDi,
    atrPercentile,
    bbWidthPct,
    squeezeOn: false,
    recommendedSchool: "volume_profile",
    recommendedReasonEn: "Low directional ADX — Volume Profile (VAH/VAL/POC), Harmonic PRZs, or Liquidity Sweeps excel.",
    recommendedReasonAr: "زخم اتجاهي منخفض — بروفايل الحجم أو الهارمونيك أو سحب السيولة تعطي أفضل إشارات.",
    confidence: Math.min(86, Math.round(66 + (25 - Math.min(25, adx)) * 0.8)),
  };
}

/**
 * Local $0 Gann & Time Cycles engine:
 * - Dominant cycle length via detrended close autocorrelation
 * - Fibonacci time-zone projections from major structural swing pivot
 * - Gann Square-of-Nine cardinal/ordinal support & resistance price levels
 */
export function analyzeGannCycles(
  bars: SimpleBar[],
  symbol?: string
): AIGannCyclesAnalysis | null {
  const n = bars.length;
  if (n < 24) return null;

  const stepMs = medianBarStepMs(bars);
  const lastBar = bars[n - 1];
  const closes = bars.map((b) => b.close);

  // Detrend closes via linear regression so autocorrelation measures true oscillation cycle
  let sumX = 0;
  let sumY = 0;
  let sumXX = 0;
  let sumXY = 0;
  for (let i = 0; i < n; i++) {
    sumX += i;
    sumY += closes[i];
    sumXX += i * i;
    sumXY += i * closes[i];
  }
  const slope = (n * sumXY - sumX * sumY) / Math.max(1e-9, n * sumXX - sumX * sumX);
  const intercept = (sumY - slope * sumX) / n;
  const detrended = closes.map((c, i) => c - (slope * i + intercept));
  const energy = detrended.reduce((acc, v) => acc + v * v, 0);

  const minLag = 6;
  const maxLag = Math.min(Math.floor(n / 2), 54);
  let dominantCycleBars = 14;
  let bestCorr = -Infinity;

  if (energy > 1e-12) {
    for (let lag = minLag; lag <= maxLag; lag++) {
      let num = 0;
      let denA = 0;
      let denB = 0;
      for (let i = 0; i < n - lag; i++) {
        num += detrended[i] * detrended[i + lag];
        denA += detrended[i] * detrended[i];
        denB += detrended[i + lag] * detrended[i + lag];
      }
      const corr = num / Math.max(1e-12, Math.sqrt(denA * denB));
      if (corr > bestCorr) {
        bestCorr = corr;
        dominantCycleBars = lag;
      }
    }
  }
  const cycleStrength = Number(Math.max(0, Math.min(1, bestCorr)).toFixed(2));

  // Anchor from major recent swing pivot
  const pivots = extractZigZagPivots(bars, 1.5);
  const anchorPivot =
    pivots.length >= 2
      ? pivots[pivots.length - 2]
      : { barIndex: Math.max(0, n - 21), timestamp: bars[Math.max(0, n - 21)].timestamp, price: bars[Math.max(0, n - 21)].close, kind: "low" as const };

  const fibNumbers = [5, 8, 13, 21, 34, 55, 89];
  const fibTimeZones: AIGannFibTimeZone[] = [];
  for (const f of fibNumbers) {
    const targetBarIdx = anchorPivot.barIndex + f;
    if (targetBarIdx >= n + 40) break;
    const isProjected = targetBarIdx >= n;
    const ts = isProjected
      ? lastBar.timestamp + (targetBarIdx - (n - 1)) * stepMs
      : bars[targetBarIdx].timestamp;
    fibTimeZones.push({
      ratio: f,
      label: `Fib ${f}`,
      barIndex: targetBarIdx,
      timestamp: ts,
      isProjected,
    });
  }

  // Next cycle turn projection from latest pivot
  const latestPivot = pivots[pivots.length - 1] ?? anchorPivot;
  const barsSinceLastPivot = Math.max(0, n - 1 - latestPivot.barIndex);
  const cycleRem = dominantCycleBars - (barsSinceLastPivot % dominantCycleBars);
  const nextCycleTurnTime = lastBar.timestamp + Math.max(1, cycleRem) * stepMs;

  // Square-of-Nine price levels around current close / anchor
  // Formula: ((sqrt(anchorPrice * scale) ± k * 0.25)^2) / scale where scale keeps sqrt in ~[10..200]
  const refPrice = lastBar.close;
  let scale = 1;
  if (refPrice > 0) {
    while (refPrice * scale < 25) scale *= 10;
    while (refPrice * scale > 2500) scale /= 10;
  }
  const sqrtBase = Math.sqrt(Math.max(1e-6, refPrice * scale));
  const angleSteps: Array<{ angle: number; factor: number }> = [
    { angle: 90, factor: 0.5 },
    { angle: 180, factor: 1.0 },
    { angle: 360, factor: 2.0 },
  ];
  const squareOf9Levels: AIGannSquareLevel[] = [];
  for (const st of angleSteps) {
    const resPx = Math.pow(sqrtBase + st.factor, 2) / scale;
    const supRoot = Math.max(0.5, sqrtBase - st.factor);
    const supPx = Math.pow(supRoot, 2) / scale;
    squareOf9Levels.push(
      { angle: st.angle, label: `Sq9 +${st.angle}°`, price: resPx, kind: "resistance" },
      { angle: -st.angle, label: `Sq9 -${st.angle}°`, price: supPx, kind: "support" }
    );
  }
  squareOf9Levels.sort((a, b) => a.price - b.price);

  // A weak cycle (< 25%) carries no directional edge
  const direction: "bullish" | "bearish" | "neutral" =
    cycleStrength < 0.25
      ? "neutral"
      : latestPivot.kind === "low"
        ? "bullish"
        : latestPivot.kind === "high"
          ? "bearish"
          : "neutral";
  const nearestRes = squareOf9Levels.find((l) => l.kind === "resistance")?.price ?? refPrice;
  const nearestSup = [...squareOf9Levels].reverse().find((l) => l.kind === "support")?.price ?? refPrice;

  return {
    dominantCycleBars,
    cycleStrength,
    nextCycleTurnTime,
    fibTimeZones,
    squareOf9Levels,
    anchorTime: anchorPivot.timestamp,
    anchorPrice: anchorPivot.price,
    direction,
    confidence: cycleStrength < 0.25 ? 45 : Math.min(88, Math.round(58 + cycleStrength * 28)),
    summaryEn: `Gann & Cycles: Dominant cycle ${dominantCycleBars} bars (strength ${(cycleStrength * 100).toFixed(0)}%), Sq9 Support ${formatAIPricePlain(nearestSup, symbol)} / Resistance ${formatAIPricePlain(nearestRes, symbol)}.`,
    summaryAr: `جان والدورات الزمنية: الدورة المهيمنة ${dominantCycleBars} شمعة (قوة ${(cycleStrength * 100).toFixed(0)}%)، مربع التسعة دعم ${formatAIPricePlain(nearestSup, symbol)} ومقاومة ${formatAIPricePlain(nearestRes, symbol)}.`,
  };
}
