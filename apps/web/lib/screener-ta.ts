export type ScreenerTimeframe = "15m" | "1h" | "4h" | "1d";

export type ScreenerRating =
  | "strong_buy"
  | "buy"
  | "neutral"
  | "sell"
  | "strong_sell";

export interface ScreenerTAResult {
  rsi14: number | null;
  ema20: number | null;
  ema50: number | null;
  ema200: number | null;
  emaTrend: "bullish" | "bearish" | "mixed";
  goldenCross: boolean;
  macdLine: number | null;
  macdSignal: number | null;
  macdCross: "bull" | "bear" | "neutral";
  atrPct: number | null;
  score: number;
  rating: ScreenerRating;
}

export interface ScreenerBar {
  high: number;
  low: number;
  close: number;
  volume?: number;
}

function calcEmaSeries(values: number[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(values.length).fill(null);
  if (values.length < period || period <= 0) return out;
  let sum = 0;
  for (let i = 0; i < period; i += 1) {
    sum += values[i];
  }
  let ema = sum / period;
  out[period - 1] = ema;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function calcRsi14(closes: number[]): number | null {
  const period = 14;
  if (closes.length <= period) return null;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += -diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  const rs = avgGain / avgLoss;
  return 100 - 100 / (1 + rs);
}

function calcAtr14Pct(bars: ScreenerBar[]): number | null {
  const period = 14;
  if (bars.length <= period) return null;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i += 1) {
    const cur = bars[i];
    const prevClose = bars[i - 1].close;
    const tr = Math.max(
      cur.high - cur.low,
      Math.abs(cur.high - prevClose),
      Math.abs(cur.low - prevClose)
    );
    trs.push(tr);
  }
  if (trs.length < period) return null;
  let atr = 0;
  for (let i = 0; i < period; i += 1) atr += trs[i];
  atr /= period;
  for (let i = period; i < trs.length; i += 1) {
    atr = (atr * (period - 1) + trs[i]) / period;
  }
  const lastClose = bars[bars.length - 1].close;
  if (!Number.isFinite(lastClose) || lastClose <= 0) return null;
  return (atr / lastClose) * 100;
}

/**
 * Pure client-side Technical Screener indicator engine.
 * Computes Wilder RSI(14), EMA(20/50/200), MACD(12,26,9), ATR%, and a composite rating.
 */
export function computeScreenerTA(bars: ScreenerBar[]): ScreenerTAResult {
  const closes = bars.map((b) => b.close);
  const lastClose = closes[closes.length - 1] ?? 0;

  const rsi14 = calcRsi14(closes);
  const ema20Arr = calcEmaSeries(closes, 20);
  const ema50Arr = calcEmaSeries(closes, 50);
  const ema200Arr = calcEmaSeries(closes, 200);

  const ema20 = ema20Arr[closes.length - 1] ?? null;
  const ema50 = ema50Arr[closes.length - 1] ?? null;
  const ema200 = ema200Arr[closes.length - 1] ?? null;

  let emaTrend: "bullish" | "bearish" | "mixed" = "mixed";
  if (ema20 !== null && ema50 !== null) {
    if (lastClose > ema20 && ema20 > ema50 && (ema200 === null || ema50 > ema200)) {
      emaTrend = "bullish";
    } else if (lastClose < ema20 && ema20 < ema50 && (ema200 === null || ema50 < ema200)) {
      emaTrend = "bearish";
    }
  }

  let goldenCross = false;
  if (ema50 !== null && ema200 !== null && ema50 > ema200) {
    goldenCross = true;
  } else if (ema20 !== null && ema50 !== null) {
    const prevIdx = Math.max(0, closes.length - 6);
    const prev20 = ema20Arr[prevIdx];
    const prev50 = ema50Arr[prevIdx];
    if (prev20 !== null && prev50 !== null && prev20 <= prev50 && ema20 > ema50) {
      goldenCross = true;
    }
  }

  const ema12Arr = calcEmaSeries(closes, 12);
  const ema26Arr = calcEmaSeries(closes, 26);
  const macdSeries: number[] = [];
  for (let i = 0; i < closes.length; i += 1) {
    const e12 = ema12Arr[i];
    const e26 = ema26Arr[i];
    if (e12 !== null && e26 !== null) {
      macdSeries.push(e12 - e26);
    }
  }
  const signalArr = calcEmaSeries(macdSeries, 9);
  const macdLine = macdSeries.length > 0 ? macdSeries[macdSeries.length - 1] : null;
  const macdSignal = signalArr.length > 0 ? signalArr[signalArr.length - 1] : null;
  let macdCross: "bull" | "bear" | "neutral" = "neutral";
  if (macdLine !== null && macdSignal !== null) {
    if (macdLine > macdSignal) macdCross = "bull";
    else if (macdLine < macdSignal) macdCross = "bear";
  }

  const atrPct = calcAtr14Pct(bars);

  let score = 0;
  if (rsi14 !== null) {
    if (rsi14 <= 30) score += 1.5;
    else if (rsi14 < 45) score += 0.5;
    else if (rsi14 >= 75) score -= 1.5;
    else if (rsi14 >= 68 && emaTrend !== "bullish") score -= 0.75;
    else if (rsi14 > 55 && emaTrend === "bullish") score += 0.5;
  }

  if (ema20 !== null && ema50 !== null) {
    if (lastClose > ema20 && ema20 > ema50) score += 2;
    else if (lastClose < ema20 && ema20 < ema50) score -= 2;
    else if (lastClose > ema50) score += 0.5;
    else if (lastClose < ema50) score -= 0.5;
  }
  if (ema50 !== null && ema200 !== null) {
    if (ema50 > ema200) score += 1;
    else if (ema50 < ema200) score -= 1;
  }

  if (macdLine !== null && macdSignal !== null) {
    const prevMacd = macdSeries[macdSeries.length - 2];
    const prevSig = signalArr[signalArr.length - 2];
    if (macdLine > macdSignal) {
      score += prevMacd !== undefined && prevSig !== null && prevMacd <= prevSig ? 1.5 : 1;
    } else if (macdLine < macdSignal) {
      score -= prevMacd !== undefined && prevSig !== null && prevMacd >= prevSig ? 1.5 : 1;
    }
  }

  let rating: ScreenerRating = "neutral";
  if (score >= 3.25) rating = "strong_buy";
  else if (score >= 1.25) rating = "buy";
  else if (score <= -3.25) rating = "strong_sell";
  else if (score <= -1.25) rating = "sell";

  return {
    rsi14,
    ema20,
    ema50,
    ema200,
    emaTrend,
    goldenCross,
    macdLine,
    macdSignal,
    macdCross,
    atrPct,
    score,
    rating,
  };
}
