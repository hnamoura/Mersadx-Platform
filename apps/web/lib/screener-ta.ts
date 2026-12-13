export type ScreenerTimeframe = "15m" | "1h" | "4h" | "1d";

export type ScreenerRating =
  | "strong_buy"
  | "buy"
  | "neutral"
  | "sell"
  | "strong_sell";

export interface TechnicalSignalRow {
  name: string;
  group: "osc" | "ma";
  value: string;
  signal: "buy" | "neutral" | "sell";
}

export interface ScreenerTAResult {
  rsi14: number | null;
  stochK: number | null;
  adx14: number | null;
  willR: number | null;
  cci20: number | null;
  bbSqueeze: boolean;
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
  oscScore: number;
  maScore: number;
  signalBreakdown: TechnicalSignalRow[];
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
  for (let i = 0; i < period; i += 1) sum += values[i];
  let ema = sum / period;
  out[period - 1] = ema;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i += 1) {
    ema = values[i] * k + ema * (1 - k);
    out[i] = ema;
  }
  return out;
}

function calcSmaLast(values: number[], period: number): number | null {
  if (values.length < period || period <= 0) return null;
  let sum = 0;
  for (let i = values.length - period; i < values.length; i++) sum += values[i];
  return sum / period;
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
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;
  }
  if (avgLoss === 0) return avgGain === 0 ? 50 : 100;
  return 100 - 100 / (1 + avgGain / avgLoss);
}

function calcStochK14(bars: ScreenerBar[]): number | null {
  const period = 14;
  if (bars.length < period) return null;
  const rawK: number[] = [];
  for (let i = period - 1; i < bars.length; i++) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - period + 1; j <= i; j++) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    const span = hi - lo;
    rawK.push(span > 1e-12 ? ((bars[i].close - lo) / span) * 100 : 50);
  }
  const smooth = rawK.slice(-3);
  return smooth.reduce((a, b) => a + b, 0) / smooth.length;
}

function calcWilliamsR14(bars: ScreenerBar[]): number | null {
  const period = 14;
  if (bars.length < period) return null;
  const slice = bars.slice(-period);
  const hi = Math.max(...slice.map((b) => b.high));
  const lo = Math.min(...slice.map((b) => b.low));
  const span = hi - lo;
  if (span <= 1e-12) return -50;
  return ((hi - bars[bars.length - 1].close) / span) * -100;
}

function calcCci20(bars: ScreenerBar[]): number | null {
  const period = 20;
  if (bars.length < period) return null;
  const tps = bars.slice(-period).map((b) => (b.high + b.low + b.close) / 3);
  const mean = tps.reduce((a, b) => a + b, 0) / period;
  const dev = tps.reduce((a, b) => a + Math.abs(b - mean), 0) / period;
  if (dev <= 1e-12) return 0;
  return (tps[tps.length - 1] - mean) / (0.015 * dev);
}

function calcAdx14(bars: ScreenerBar[]): number | null {
  const period = 14;
  if (bars.length < period * 2 + 2) return null;
  const trs: number[] = [];
  const pdms: number[] = [];
  const ndms: number[] = [];
  for (let i = 1; i < bars.length; i++) {
    const up = bars[i].high - bars[i - 1].high;
    const dn = bars[i - 1].low - bars[i].low;
    pdms.push(up > dn && up > 0 ? up : 0);
    ndms.push(dn > up && dn > 0 ? dn : 0);
    trs.push(Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - bars[i - 1].close), Math.abs(bars[i].low - bars[i - 1].close)));
  }
  const dxList: number[] = [];
  let sTr = 0, sP = 0, sN = 0;
  for (let i = 0; i < trs.length; i++) {
    if (i < period) {
      sTr += trs[i];
      sP += pdms[i];
      sN += ndms[i];
      if (i === period - 1 && sTr > 1e-12) {
        const pdi = (sP / sTr) * 100;
        const ndi = (sN / sTr) * 100;
        if (pdi + ndi > 0) dxList.push((Math.abs(pdi - ndi) / (pdi + ndi)) * 100);
      }
    } else {
      sTr = sTr - sTr / period + trs[i];
      sP = sP - sP / period + pdms[i];
      sN = sN - sN / period + ndms[i];
      if (sTr > 1e-12) {
        const pdi = (sP / sTr) * 100;
        const ndi = (sN / sTr) * 100;
        dxList.push(pdi + ndi > 0 ? (Math.abs(pdi - ndi) / (pdi + ndi)) * 100 : 0);
      }
    }
  }
  if (dxList.length < period) return null;
  let adx = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxList.length; i++) adx = (adx * (period - 1) + dxList[i]) / period;
  return adx;
}

function calcBbSqueeze(closes: number[]): boolean {
  const period = 20;
  if (closes.length < period + 20) return false;
  const bws: number[] = [];
  for (let end = closes.length - 19; end <= closes.length; end++) {
    const win = closes.slice(end - period, end);
    const mean = win.reduce((a, b) => a + b, 0) / period;
    const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / period);
    bws.push(mean > 0 ? ((4 * sd) / mean) * 100 : 0);
  }
  const latest = bws[bws.length - 1];
  const avg = bws.reduce((a, b) => a + b, 0) / bws.length;
  return latest > 0 && (latest < avg * 0.72 || latest < 3.5);
}

function calcAtr14Pct(bars: ScreenerBar[]): number | null {
  const period = 14;
  if (bars.length <= period) return null;
  const trs: number[] = [];
  for (let i = 1; i < bars.length; i += 1) {
    const cur = bars[i];
    const prevClose = bars[i - 1].close;
    trs.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prevClose), Math.abs(cur.low - prevClose)));
  }
  if (trs.length < period) return null;
  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i += 1) atr = (atr * (period - 1) + trs[i]) / period;
  const lastClose = bars[bars.length - 1].close;
  if (!Number.isFinite(lastClose) || lastClose <= 0) return null;
  return (atr / lastClose) * 100;
}

export function computeScreenerTA(bars: ScreenerBar[]): ScreenerTAResult {
  const closes = bars.map((b) => b.close);
  const lastClose = closes[closes.length - 1] ?? 0;

  const rsi14 = calcRsi14(closes);
  const stochK = calcStochK14(bars);
  const adx14 = calcAdx14(bars);
  const willR = calcWilliamsR14(bars);
  const cci20 = calcCci20(bars);
  const bbSqueeze = calcBbSqueeze(closes);

  const ema10Arr = calcEmaSeries(closes, 10);
  const ema20Arr = calcEmaSeries(closes, 20);
  const ema50Arr = calcEmaSeries(closes, 50);
  const ema200Arr = calcEmaSeries(closes, 200);

  const ema10 = ema10Arr[closes.length - 1] ?? null;
  const ema20 = ema20Arr[closes.length - 1] ?? null;
  const ema50 = ema50Arr[closes.length - 1] ?? null;
  const ema200 = ema200Arr[closes.length - 1] ?? null;
  const sma20 = calcSmaLast(closes, 20);
  const sma50 = calcSmaLast(closes, 50);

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
    if (prev20 !== null && prev50 !== null && prev20 <= prev50 && ema20 > ema50) goldenCross = true;
  }

  const ema12Arr = calcEmaSeries(closes, 12);
  const ema26Arr = calcEmaSeries(closes, 26);
  const macdSeries: number[] = [];
  for (let i = 0; i < closes.length; i += 1) {
    const e12 = ema12Arr[i];
    const e26 = ema26Arr[i];
    if (e12 !== null && e26 !== null) macdSeries.push(e12 - e26);
  }
  const signalArr = calcEmaSeries(macdSeries, 9);
  const macdLine = macdSeries.length > 0 ? macdSeries[macdSeries.length - 1] : null;
  const macdSignal = signalArr.length > 0 ? signalArr[signalArr.length - 1] : null;
  let macdCross: "bull" | "bear" | "neutral" = "neutral";
  if (macdLine !== null && macdSignal !== null) {
    macdCross = macdLine > macdSignal ? "bull" : macdLine < macdSignal ? "bear" : "neutral";
  }

  const atrPct = calcAtr14Pct(bars);

  const signalBreakdown: TechnicalSignalRow[] = [];
  const pushSig = (name: string, group: "osc" | "ma", val: number | null, sig: "buy" | "neutral" | "sell", fmt = (v: number) => v.toFixed(1)) => {
    if (val === null) return;
    signalBreakdown.push({ name, group, value: fmt(val), signal: sig });
  };
  pushSig("RSI (14)", "osc", rsi14, rsi14 !== null ? (rsi14 <= 35 ? "buy" : rsi14 >= 68 ? "sell" : "neutral") : "neutral");
  pushSig("Stoch %K (14)", "osc", stochK, stochK !== null ? (stochK <= 25 ? "buy" : stochK >= 78 ? "sell" : "neutral") : "neutral");
  pushSig("CCI (20)", "osc", cci20, cci20 !== null ? (cci20 <= -100 ? "buy" : cci20 >= 100 ? "sell" : "neutral") : "neutral", (v) => v.toFixed(0));
  pushSig("Williams %R", "osc", willR, willR !== null ? (willR <= -80 ? "buy" : willR >= -20 ? "sell" : "neutral") : "neutral");
  pushSig("MACD (12,26)", "osc", macdLine, macdCross === "bull" ? "buy" : macdCross === "bear" ? "sell" : "neutral", (v) => v.toPrecision(3));

  const maList: Array<[string, number | null]> = [
    ["EMA (10)", ema10],
    ["EMA (20)", ema20],
    ["SMA (20)", sma20],
    ["EMA (50)", ema50],
    ["SMA (50)", sma50],
    ["EMA (200)", ema200],
  ];
  for (const [label, mv] of maList) {
    if (mv !== null) {
      signalBreakdown.push({
        name: label,
        group: "ma",
        value: mv >= 100 ? mv.toFixed(2) : mv.toPrecision(4),
        signal: lastClose > mv ? "buy" : lastClose < mv ? "sell" : "neutral",
      });
    }
  }

  let oscScore = 0;
  let maScore = 0;
  for (const row of signalBreakdown) {
    const delta = row.signal === "buy" ? 1 : row.signal === "sell" ? -1 : 0;
    if (row.group === "osc") oscScore += delta;
    else maScore += delta;
  }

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
  if (ema50 !== null && ema200 !== null) score += ema50 > ema200 ? 1 : -1;
  if (macdLine !== null && macdSignal !== null) {
    const prevMacd = macdSeries[macdSeries.length - 2];
    const prevSig = signalArr[signalArr.length - 2];
    if (macdLine > macdSignal) score += prevMacd !== undefined && prevSig !== null && prevMacd <= prevSig ? 1.5 : 1;
    else if (macdLine < macdSignal) score -= prevMacd !== undefined && prevSig !== null && prevMacd >= prevSig ? 1.5 : 1;
  }

  let rating: ScreenerRating = "neutral";
  if (score >= 3.25) rating = "strong_buy";
  else if (score >= 1.25) rating = "buy";
  else if (score <= -3.25) rating = "strong_sell";
  else if (score <= -1.25) rating = "sell";

  return {
    rsi14,
    stochK,
    adx14,
    willR,
    cci20,
    bbSqueeze,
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
    oscScore,
    maScore,
    signalBreakdown,
  };
}
