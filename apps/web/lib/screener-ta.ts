export type ScreenerTimeframe = "15m" | "1h" | "4h" | "1d";

export type ScreenerRating =
  | "strong_buy"
  | "buy"
  | "neutral"
  | "sell"
  | "strong_sell";

export type ScreenerRegime = "trending" | "squeeze" | "chop" | "stretched";

export interface TechnicalSignalRow {
  name: string;
  group: "osc" | "ma";
  value: string;
  signal: "buy" | "neutral" | "sell";
}

export interface ScreenerIndicatorBadge {
  id: string;
  label: string;
  state: "bull" | "bear" | "neutral";
  value?: string;
}

export interface ScreenerPillarBreakdown {
  id: "trend" | "momentum" | "volume" | "volatility";
  score: number; // -100 to +100
  baseWeight: number; // 0.35, 0.30, 0.20, 0.15
  activeWeight: number; // normalized to sum to 1.0 across available pillars
  available: boolean;
}

export interface ScreenerTAResult {
  // Legacy / core fields (kept for full backwards compatibility)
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
  score: number; // -100 to +100 composite score
  rating: ScreenerRating;
  oscScore: number;
  maScore: number;
  signalBreakdown: TechnicalSignalRow[];

  // Institutional 4-Pillar Regime-Aware additions
  regime: ScreenerRegime;
  hasVolume: boolean;
  superTrendDir: "bull" | "bear" | "neutral";
  vwap: number | null;
  aboveVwap: boolean | null;
  plusDI: number | null;
  minusDI: number | null;
  macdHist: number | null;
  macdHistSlope: "expanding" | "fading" | "neutral";
  stochRsi: number | null;
  mfi14: number | null;
  rvol: number | null;
  obvSlope: "bull" | "bear" | "flat";
  cmf20: number | null;
  keltnerSqueeze: boolean;
  exhaustionConflict: boolean;
  conflicts: string[];
  pillars: {
    trend: ScreenerPillarBreakdown;
    momentum: ScreenerPillarBreakdown;
    volume: ScreenerPillarBreakdown;
    volatility: ScreenerPillarBreakdown;
  };
  indicatorBadges: ScreenerIndicatorBadge[];
}

export interface ScreenerBar {
  high: number;
  low: number;
  close: number;
  open?: number;
  volume?: number;
  openTime?: number;
  timestamp?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) return 0;
  return Math.max(lo, Math.min(hi, v));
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
  for (let i = values.length - period; i < values.length; i += 1) sum += values[i];
  return sum / period;
}

function calcRsiSeries(closes: number[], period = 14): Array<number | null> {
  const out: Array<number | null> = new Array(closes.length).fill(null);
  if (closes.length <= period) return out;
  let gains = 0;
  let losses = 0;
  for (let i = 1; i <= period; i += 1) {
    const diff = closes[i] - closes[i - 1];
    if (diff >= 0) gains += diff;
    else losses += -diff;
  }
  let avgGain = gains / period;
  let avgLoss = losses / period;
  out[period] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  for (let i = period + 1; i < closes.length; i += 1) {
    const diff = closes[i] - closes[i - 1];
    avgGain = (avgGain * (period - 1) + (diff > 0 ? diff : 0)) / period;
    avgLoss = (avgLoss * (period - 1) + (diff < 0 ? -diff : 0)) / period;
    out[i] = avgLoss === 0 ? (avgGain === 0 ? 50 : 100) : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return out;
}

function calcStochRsiLast(rsiSeries: Array<number | null>, period = 14): number | null {
  const valid = rsiSeries.filter((x): x is number => x !== null && Number.isFinite(x));
  if (valid.length < period) return null;
  const win = valid.slice(-period);
  let lo = Infinity;
  let hi = -Infinity;
  for (const v of win) {
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  const span = hi - lo;
  if (span <= 1e-12) return 50;
  return ((valid[valid.length - 1] - lo) / span) * 100;
}

function calcStochK14(bars: ScreenerBar[]): number | null {
  const period = 14;
  if (bars.length < period) return null;
  const rawK: number[] = [];
  for (let i = Math.max(period - 1, bars.length - 5); i < bars.length; i += 1) {
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = i - period + 1; j <= i; j += 1) {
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
  let hi = -Infinity;
  let lo = Infinity;
  for (const b of slice) {
    if (b.high > hi) hi = b.high;
    if (b.low < lo) lo = b.low;
  }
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

function calcAdxDi14(bars: ScreenerBar[]): {
  adx: number | null;
  plusDI: number | null;
  minusDI: number | null;
} {
  const period = 14;
  if (bars.length < period * 2 + 2) return { adx: null, plusDI: null, minusDI: null };
  const trs: number[] = [];
  const pdms: number[] = [];
  const ndms: number[] = [];
  for (let i = 1; i < bars.length; i += 1) {
    const up = bars[i].high - bars[i - 1].high;
    const dn = bars[i - 1].low - bars[i].low;
    pdms.push(up > dn && up > 0 ? up : 0);
    ndms.push(dn > up && dn > 0 ? dn : 0);
    trs.push(
      Math.max(
        bars[i].high - bars[i].low,
        Math.abs(bars[i].high - bars[i - 1].close),
        Math.abs(bars[i].low - bars[i - 1].close)
      )
    );
  }
  const dxList: number[] = [];
  let sTr = 0;
  let sP = 0;
  let sN = 0;
  let lastPlusDI: number | null = null;
  let lastMinusDI: number | null = null;
  for (let i = 0; i < trs.length; i += 1) {
    if (i < period) {
      sTr += trs[i];
      sP += pdms[i];
      sN += ndms[i];
      if (i === period - 1 && sTr > 1e-12) {
        const pdi = (sP / sTr) * 100;
        const ndi = (sN / sTr) * 100;
        lastPlusDI = pdi;
        lastMinusDI = ndi;
        if (pdi + ndi > 0) dxList.push((Math.abs(pdi - ndi) / (pdi + ndi)) * 100);
      }
    } else {
      sTr = sTr - sTr / period + trs[i];
      sP = sP - sP / period + pdms[i];
      sN = sN - sN / period + ndms[i];
      if (sTr > 1e-12) {
        const pdi = (sP / sTr) * 100;
        const ndi = (sN / sTr) * 100;
        lastPlusDI = pdi;
        lastMinusDI = ndi;
        dxList.push(pdi + ndi > 0 ? (Math.abs(pdi - ndi) / (pdi + ndi)) * 100 : 0);
      }
    }
  }
  if (dxList.length < period) return { adx: null, plusDI: lastPlusDI, minusDI: lastMinusDI };
  let adx = dxList.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < dxList.length; i += 1) adx = (adx * (period - 1) + dxList[i]) / period;
  return { adx, plusDI: lastPlusDI, minusDI: lastMinusDI };
}

function calcAtrSeries(bars: ScreenerBar[], period: number): Array<number | null> {
  const out: Array<number | null> = new Array(bars.length).fill(null);
  if (bars.length <= period) return out;
  const trs: number[] = [bars[0].high - bars[0].low];
  for (let i = 1; i < bars.length; i += 1) {
    const cur = bars[i];
    const prevClose = bars[i - 1].close;
    trs.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prevClose), Math.abs(cur.low - prevClose)));
  }
  let atr = 0;
  for (let i = 1; i <= period; i += 1) atr += trs[i];
  atr /= period;
  out[period] = atr;
  for (let i = period + 1; i < bars.length; i += 1) {
    atr = (atr * (period - 1) + trs[i]) / period;
    out[i] = atr;
  }
  return out;
}

function calcSuperTrend(bars: ScreenerBar[], period = 10, mult = 3): "bull" | "bear" | "neutral" {
  if (bars.length <= period + 2) return "neutral";
  const atrArr = calcAtrSeries(bars, period);
  let upperBand = 0;
  let lowerBand = 0;
  let dir = 1; // 1 = bull, -1 = bear
  let initialized = false;

  for (let i = period; i < bars.length; i += 1) {
    const atr = atrArr[i];
    if (atr === null || !Number.isFinite(atr)) continue;
    const hl2 = (bars[i].high + bars[i].low) / 2;
    const basicUpper = hl2 + mult * atr;
    const basicLower = hl2 - mult * atr;
    if (!initialized) {
      upperBand = basicUpper;
      lowerBand = basicLower;
      dir = bars[i].close >= hl2 ? 1 : -1;
      initialized = true;
      continue;
    }
    const prevClose = bars[i - 1].close;
    upperBand = basicUpper < upperBand || prevClose > upperBand ? basicUpper : upperBand;
    lowerBand = basicLower > lowerBand || prevClose < lowerBand ? basicLower : lowerBand;
    if (bars[i].close > upperBand) dir = 1;
    else if (bars[i].close < lowerBand) dir = -1;
  }
  if (!initialized) return "neutral";
  return dir === 1 ? "bull" : "bear";
}

function calcRollingVwap(bars: ScreenerBar[], hasVolume: boolean, window = 50): number | null {
  const start = Math.max(0, bars.length - window);
  let pv = 0;
  let volSum = 0;
  for (let i = start; i < bars.length; i += 1) {
    const b = bars[i];
    const tp = (b.high + b.low + b.close) / 3;
    if (hasVolume) {
      const v = typeof b.volume === "number" && Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0;
      pv += tp * v;
      volSum += v;
    } else {
      pv += tp;
      volSum += 1;
    }
  }
  if (volSum <= 0) return null;
  return pv / volSum;
}

function calcBbAndKeltnerSqueeze(bars: ScreenerBar[], closes: number[]): {
  bbSqueeze: boolean;
  keltnerSqueeze: boolean;
  bbPosition: number | null; // -1 (at lower) to +1 (at upper)
} {
  const period = 20;
  if (closes.length < period) {
    return { bbSqueeze: false, keltnerSqueeze: false, bbPosition: null };
  }
  const win = closes.slice(-period);
  const mean = win.reduce((a, b) => a + b, 0) / period;
  const sd = Math.sqrt(win.reduce((a, b) => a + (b - mean) ** 2, 0) / period);
  const bbUpper = mean + 2 * sd;
  const bbLower = mean - 2 * sd;
  const bbPosition = sd > 1e-12 ? clamp((closes[closes.length - 1] - mean) / (2 * sd), -1.5, 1.5) : 0;

  let bbSqueeze = false;
  if (closes.length >= period + 20) {
    const bws: number[] = [];
    for (let end = closes.length - 19; end <= closes.length; end += 1) {
      const w = closes.slice(end - period, end);
      const m = w.reduce((a, b) => a + b, 0) / period;
      const s = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / period);
      bws.push(m > 0 ? ((4 * s) / m) * 100 : 0);
    }
    const latest = bws[bws.length - 1];
    const avg = bws.reduce((a, b) => a + b, 0) / bws.length;
    bbSqueeze = latest > 0 && (latest < avg * 0.72 || latest < 3.5);
  }

  let keltnerSqueeze = false;
  const ema20Arr = calcEmaSeries(closes, period);
  const atr20Arr = calcAtrSeries(bars, period);
  const e20 = ema20Arr[closes.length - 1];
  const a20 = atr20Arr[bars.length - 1];
  if (e20 !== null && a20 !== null && a20 > 0) {
    const kcUpper = e20 + 1.5 * a20;
    const kcLower = e20 - 1.5 * a20;
    keltnerSqueeze = bbUpper <= kcUpper && bbLower >= kcLower;
  }

  return { bbSqueeze: bbSqueeze || keltnerSqueeze, keltnerSqueeze, bbPosition };
}

function calcMfi14(bars: ScreenerBar[], hasVolume: boolean): number | null {
  if (!hasVolume) return null;
  const period = 14;
  if (bars.length <= period) return null;
  let posFlow = 0;
  let negFlow = 0;
  for (let i = bars.length - period; i < bars.length; i += 1) {
    const tp = (bars[i].high + bars[i].low + bars[i].close) / 3;
    const prevTp = (bars[i - 1].high + bars[i - 1].low + bars[i - 1].close) / 3;
    const v = Math.max(0, bars[i].volume ?? 0);
    const mf = tp * v;
    if (tp > prevTp) posFlow += mf;
    else if (tp < prevTp) negFlow += mf;
  }
  if (posFlow + negFlow <= 0) return null;
  if (negFlow === 0) return 100;
  const mr = posFlow / negFlow;
  return 100 - 100 / (1 + mr);
}

function calcRvol(bars: ScreenerBar[], hasVolume: boolean, period = 20): number | null {
  if (!hasVolume || bars.length < period + 1) return null;
  const prevSlice = bars.slice(-period - 1, -1);
  let sum = 0;
  for (const b of prevSlice) sum += Math.max(0, b.volume ?? 0);
  const avg = sum / period;
  if (avg <= 0) return null;
  const curVol = Math.max(0, bars[bars.length - 1].volume ?? 0);
  return curVol / avg;
}

function calcObvSlope(bars: ScreenerBar[], hasVolume: boolean): "bull" | "bear" | "flat" {
  if (!hasVolume || bars.length < 15) return "flat";
  const start = Math.max(1, bars.length - 40);
  const obv: number[] = [0];
  for (let i = start; i < bars.length; i += 1) {
    const prev = obv[obv.length - 1];
    const v = Math.max(0, bars[i].volume ?? 0);
    if (bars[i].close > bars[i - 1].close) obv.push(prev + v);
    else if (bars[i].close < bars[i - 1].close) obv.push(prev - v);
    else obv.push(prev);
  }
  if (obv.length < 10) return "flat";
  const recent = obv.slice(-5).reduce((a, b) => a + b, 0) / 5;
  const prior = obv.slice(-10, -5).reduce((a, b) => a + b, 0) / 5;
  const range = Math.max(1e-9, Math.max(...obv.slice(-10)) - Math.min(...obv.slice(-10)));
  const diff = (recent - prior) / range;
  if (diff > 0.15) return "bull";
  if (diff < -0.15) return "bear";
  return "flat";
}

function calcCmf20(bars: ScreenerBar[], hasVolume: boolean, period = 20): number | null {
  if (!hasVolume || bars.length < period) return null;
  let mfvSum = 0;
  let volSum = 0;
  for (let i = bars.length - period; i < bars.length; i += 1) {
    const b = bars[i];
    const v = Math.max(0, b.volume ?? 0);
    const span = b.high - b.low;
    const mfm = span > 1e-12 ? ((b.close - b.low) - (b.high - b.close)) / span : 0;
    mfvSum += mfm * v;
    volSum += v;
  }
  if (volSum <= 0) return null;
  return clamp(mfvSum / volSum, -1, 1);
}

function calcAtr14Pct(bars: ScreenerBar[]): number | null {
  const atrSeries = calcAtrSeries(bars, 14);
  const atr = atrSeries[bars.length - 1];
  const lastClose = bars[bars.length - 1]?.close ?? 0;
  if (atr === null || !Number.isFinite(lastClose) || lastClose <= 0) return null;
  return (atr / lastClose) * 100;
}

export function computeScreenerTA(bars: ScreenerBar[]): ScreenerTAResult {
  const closes = bars.map((b) => b.close);
  const n = closes.length;
  const lastClose = closes[n - 1] ?? 0;

  // Detect volume availability (Forex/Indices often emit 0/missing volume)
  const volSlice = bars.slice(-Math.min(25, n));
  const nonZeroVolCount = volSlice.filter(
    (b) => typeof b.volume === "number" && Number.isFinite(b.volume) && b.volume > 0
  ).length;
  const hasVolume = nonZeroVolCount >= Math.max(3, Math.floor(volSlice.length * 0.25));

  // Core indicators (O(N))
  const rsiSeries = calcRsiSeries(closes, 14);
  const rsi14 = rsiSeries[n - 1] ?? null;
  const stochRsi = calcStochRsiLast(rsiSeries, 14);
  const stochK = calcStochK14(bars);
  const { adx: adx14, plusDI, minusDI } = calcAdxDi14(bars);
  const willR = calcWilliamsR14(bars);
  const cci20 = calcCci20(bars);
  const { bbSqueeze, keltnerSqueeze, bbPosition } = calcBbAndKeltnerSqueeze(bars, closes);
  const superTrendDir = calcSuperTrend(bars, 10, 3);
  const vwap = calcRollingVwap(bars, hasVolume, 50);
  const aboveVwap = vwap !== null && lastClose > 0 ? lastClose >= vwap : null;

  const ema10Arr = calcEmaSeries(closes, 10);
  const ema20Arr = calcEmaSeries(closes, 20);
  const ema50Arr = calcEmaSeries(closes, 50);
  const ema200Arr = calcEmaSeries(closes, 200);

  const ema10 = ema10Arr[n - 1] ?? null;
  const ema20 = ema20Arr[n - 1] ?? null;
  const ema50 = ema50Arr[n - 1] ?? null;
  const ema200 = ema200Arr[n - 1] ?? null;
  const prevEma20 = n > 5 ? ema20Arr[n - 6] : null;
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
    const prevIdx = Math.max(0, n - 6);
    const prev20 = ema20Arr[prevIdx];
    const prev50 = ema50Arr[prevIdx];
    if (prev20 !== null && prev50 !== null && prev20 <= prev50 && ema20 > ema50) goldenCross = true;
  }

  // MACD (12, 26, 9) + histogram slope
  const ema12Arr = calcEmaSeries(closes, 12);
  const ema26Arr = calcEmaSeries(closes, 26);
  const macdSeries: number[] = [];
  for (let i = 0; i < n; i += 1) {
    const e12 = ema12Arr[i];
    const e26 = ema26Arr[i];
    if (e12 !== null && e26 !== null) macdSeries.push(e12 - e26);
  }
  const signalArr = calcEmaSeries(macdSeries, 9);
  const mLen = macdSeries.length;
  const macdLine = mLen > 0 ? macdSeries[mLen - 1] : null;
  const macdSignal = mLen > 0 ? signalArr[mLen - 1] : null;
  const prevMacd = mLen > 1 ? macdSeries[mLen - 2] : null;
  const prevSig = mLen > 1 ? signalArr[mLen - 2] : null;
  const macdHist = macdLine !== null && macdSignal !== null ? macdLine - macdSignal : null;
  const prevHist = prevMacd !== null && prevSig !== null ? prevMacd - prevSig : null;

  let macdCross: "bull" | "bear" | "neutral" = "neutral";
  if (macdLine !== null && macdSignal !== null) {
    macdCross = macdLine > macdSignal ? "bull" : macdLine < macdSignal ? "bear" : "neutral";
  }
  let macdHistSlope: "expanding" | "fading" | "neutral" = "neutral";
  if (macdHist !== null && prevHist !== null) {
    if (Math.abs(macdHist) > Math.abs(prevHist)) macdHistSlope = "expanding";
    else if (Math.abs(macdHist) < Math.abs(prevHist)) macdHistSlope = "fading";
  }

  const mfi14 = calcMfi14(bars, hasVolume);
  const rvol = calcRvol(bars, hasVolume, 20);
  const obvSlope = calcObvSlope(bars, hasVolume);
  const cmf20 = calcCmf20(bars, hasVolume, 20);
  const atrPct = calcAtr14Pct(bars);

  // ── Pillar 1: Trend & Structure (35% base) ────────────────────────────────
  let trendRaw = 0;
  let trendMax = 0;

  if (ema20 !== null && ema50 !== null) {
    trendMax += 40;
    if (ema200 !== null) {
      if (lastClose > ema20 && ema20 > ema50 && ema50 > ema200) trendRaw += 40;
      else if (lastClose < ema20 && ema20 < ema50 && ema50 < ema200) trendRaw -= 40;
      else if (lastClose > ema50 && ema50 > ema200) trendRaw += 22;
      else if (lastClose < ema50 && ema50 < ema200) trendRaw -= 22;
      else if (lastClose > ema20) trendRaw += 10;
      else if (lastClose < ema20) trendRaw -= 10;
    } else {
      // Short-history fallback (<200 bars): EMA20/50 alignment only, never NaN
      if (lastClose > ema20 && ema20 > ema50) trendRaw += 36;
      else if (lastClose < ema20 && ema20 < ema50) trendRaw -= 36;
      else if (lastClose > ema50) trendRaw += 14;
      else if (lastClose < ema50) trendRaw -= 14;
    }
    if (prevEma20 !== null && ema20 > 0) {
      const slopePct = ((ema20 - prevEma20) / ema20) * 100;
      trendRaw += clamp(slopePct * 8, -10, 10);
      trendMax += 10;
    }
  }
  if (superTrendDir !== "neutral") {
    trendMax += 25;
    trendRaw += superTrendDir === "bull" ? 25 : -25;
  }
  if (aboveVwap !== null) {
    trendMax += 15;
    trendRaw += aboveVwap ? 15 : -15;
  }
  if (adx14 !== null && plusDI !== null && minusDI !== null) {
    trendMax += 20;
    const diBias = plusDI >= minusDI ? 1 : -1;
    const diSpread = Math.abs(plusDI - minusDI);
    const strength = adx14 >= 25 ? 1 : adx14 >= 18 ? 0.65 : 0.25;
    trendRaw += diBias * Math.min(20, (diSpread / 18) * 20) * strength;
  }
  const trendScore = trendMax > 0 ? clamp((trendRaw / trendMax) * 100, -100, 100) : 0;

  // ── Pillar 2: Momentum & Exhaustion Control (30% base) ────────────────────
  let momRaw = 0;
  let momMax = 0;

  if (macdLine !== null && macdSignal !== null) {
    momMax += 40;
    if (macdCross === "bull") {
      momRaw += macdHistSlope === "expanding" ? 40 : 18;
    } else if (macdCross === "bear") {
      momRaw -= macdHistSlope === "expanding" ? 40 : 18;
    }
  }

  const isOverboughtStretched =
    rsi14 !== null && stochK !== null && rsi14 > 75 && stochK > 80;
  const isOversoldStretched =
    rsi14 !== null && stochK !== null && rsi14 < 25 && stochK < 20;

  if (rsi14 !== null) {
    momMax += 30;
    if (isOverboughtStretched) {
      // Exhaustion dampening: chasing extreme overbought penalizes bullish momentum
      momRaw += macdCross === "bear" || macdHistSlope === "fading" ? -28 : -10;
    } else if (isOversoldStretched) {
      momRaw += macdCross === "bull" || macdHistSlope === "fading" ? 28 : 10;
    } else if (rsi14 >= 52 && rsi14 <= 70) {
      momRaw += 24;
    } else if (rsi14 > 70) {
      momRaw += emaTrend === "bullish" && macdCross === "bull" ? 6 : -12;
    } else if (rsi14 <= 48 && rsi14 >= 30) {
      momRaw -= 24;
    } else if (rsi14 < 30) {
      momRaw += emaTrend === "bearish" && macdCross === "bear" ? -6 : 12;
    }
  }

  if (stochK !== null) {
    momMax += 15;
    const sVal = stochRsi !== null ? (stochK + stochRsi) / 2 : stochK;
    if (sVal > 85) momRaw -= 12;
    else if (sVal < 15) momRaw += 12;
    else if (sVal >= 55) momRaw += 8;
    else if (sVal <= 45) momRaw -= 8;
  }

  if (mfi14 !== null && hasVolume) {
    momMax += 15;
    if (mfi14 >= 55 && mfi14 <= 80) momRaw += 12;
    else if (mfi14 > 80) momRaw -= 10;
    else if (mfi14 <= 45 && mfi14 >= 20) momRaw -= 12;
    else if (mfi14 < 20) momRaw += 10;
  }
  const momentumScore = momMax > 0 ? clamp((momRaw / momMax) * 100, -100, 100) : 0;

  // ── Pillar 3: Volume & Institutional Flow (20% base, omitted if zero vol) ──
  let volScore = 0;
  if (hasVolume) {
    let vRaw = 0;
    let vMax = 0;
    const priceDir = ema20 !== null && prevEma20 !== null ? (ema20 >= prevEma20 ? 1 : -1) : lastClose >= (bars[Math.max(0, n - 6)]?.close ?? lastClose) ? 1 : -1;

    if (rvol !== null) {
      vMax += 30;
      if (rvol >= 1.5) vRaw += priceDir * Math.min(30, (rvol - 1) * 20);
      else if (rvol < 0.7) vRaw += 0;
      else vRaw += priceDir * 6;
    }
    if (obvSlope !== "flat") {
      vMax += 35;
      vRaw += obvSlope === "bull" ? 35 : -35;
    }
    if (cmf20 !== null) {
      vMax += 35;
      vRaw += clamp(cmf20 * 140, -35, 35);
    }
    volScore = vMax > 0 ? clamp((vRaw / vMax) * 100, -100, 100) : 0;
  }

  // ── Pillar 4: Volatility & Breakout Regime (15% base) ─────────────────────
  let vRegRaw = 0;
  let vRegMax = 50;
  const donchWin = bars.slice(-Math.min(20, n));
  let dHi = -Infinity;
  let dLo = Infinity;
  for (const b of donchWin) {
    if (b.high > dHi) dHi = b.high;
    if (b.low < dLo) dLo = b.low;
  }
  const dSpan = dHi - dLo;
  const dPos = dSpan > 1e-12 ? (lastClose - dLo) / dSpan : 0.5; // 0..1
  vRegRaw += (dPos - 0.5) * 60; // -30..+30
  if (bbPosition !== null) {
    vRegMax += 20;
    vRegRaw += clamp(bbPosition, -1, 1) * 15;
  }
  if (bbSqueeze) {
    // Squeeze bias leans modestly in the direction of trend/VWAP
    vRegMax += 15;
    vRegRaw += (superTrendDir === "bull" ? 1 : superTrendDir === "bear" ? -1 : 0) * 12;
  }
  const volatilityScore = clamp((vRegRaw / vRegMax) * 100, -100, 100);

  // Dynamic weight normalization (omits Volume pillar cleanly for Forex/Indices)
  const baseWeights = {
    trend: 0.35,
    momentum: 0.30,
    volume: hasVolume ? 0.20 : 0,
    volatility: 0.15,
  };
  const totalW = baseWeights.trend + baseWeights.momentum + baseWeights.volume + baseWeights.volatility;
  const wTrend = baseWeights.trend / totalW;
  const wMom = baseWeights.momentum / totalW;
  const wVol = baseWeights.volume / totalW;
  const wVolat = baseWeights.volatility / totalW;

  let composite =
    trendScore * wTrend +
    momentumScore * wMom +
    (hasVolume ? volScore * wVol : 0) +
    volatilityScore * wVolat;

  // Low-ADX Chop Dampener: prevents choppy/sideways markets from emitting Strong Buy / Strong Sell
  const isChop = adx14 !== null && adx14 < 18;
  if (isChop) {
    composite *= 0.55;
  }

  // Conflict detection & exhaustion dampening
  const conflicts: string[] = [];
  const bullExhaustionConflict =
    composite > 0 &&
    (isOverboughtStretched || (rsi14 !== null && rsi14 >= 72)) &&
    (macdCross === "bear" || macdHistSlope === "fading");
  const bearExhaustionConflict =
    composite < 0 &&
    (isOversoldStretched || (rsi14 !== null && rsi14 <= 28)) &&
    (macdCross === "bull" || macdHistSlope === "fading");
  const exhaustionConflict = bullExhaustionConflict || bearExhaustionConflict;

  if (bullExhaustionConflict) {
    conflicts.push("Overbought exhaustion with fading/bearish MACD");
    composite = Math.min(composite, 45);
  }
  if (bearExhaustionConflict) {
    conflicts.push("Oversold exhaustion with fading/bullish MACD");
    composite = Math.max(composite, -45);
  }
  if (isChop) {
    conflicts.push("Low ADX (<18) choppy regime dampener applied");
  }

  const score = Math.round(clamp(composite, -100, 100));

  // Regime label
  let regime: ScreenerRegime = "trending";
  if (exhaustionConflict || isOverboughtStretched || isOversoldStretched) {
    regime = "stretched";
  } else if (bbSqueeze || keltnerSqueeze) {
    regime = "squeeze";
  } else if (isChop) {
    regime = "chop";
  }

  // Conflict-checked rating tiers
  const trendMomAgreeBull = trendScore >= 20 && momentumScore >= 10 && macdCross !== "bear";
  const trendMomAgreeBear = trendScore <= -20 && momentumScore <= -10 && macdCross !== "bull";

  let rating: ScreenerRating = "neutral";
  if (score >= 60 && trendMomAgreeBull && !bullExhaustionConflict && !isChop) {
    rating = "strong_buy";
  } else if (score >= 20) {
    rating = "buy";
  } else if (score <= -60 && trendMomAgreeBear && !bearExhaustionConflict && !isChop) {
    rating = "strong_sell";
  } else if (score <= -20) {
    rating = "sell";
  }

  // Legacy signal breakdown (for TechnicalGauge & backwards compatibility)
  const signalBreakdown: TechnicalSignalRow[] = [];
  const pushSig = (
    name: string,
    group: "osc" | "ma",
    val: number | null,
    sig: "buy" | "neutral" | "sell",
    fmt = (v: number) => v.toFixed(1)
  ) => {
    if (val === null) return;
    signalBreakdown.push({ name, group, value: fmt(val), signal: sig });
  };
  pushSig(
    "RSI (14)",
    "osc",
    rsi14,
    rsi14 !== null ? (rsi14 <= 35 ? "buy" : rsi14 >= 68 ? "sell" : "neutral") : "neutral"
  );
  pushSig(
    "Stoch %K (14)",
    "osc",
    stochK,
    stochK !== null ? (stochK <= 25 ? "buy" : stochK >= 78 ? "sell" : "neutral") : "neutral"
  );
  pushSig(
    "CCI (20)",
    "osc",
    cci20,
    cci20 !== null ? (cci20 <= -100 ? "buy" : cci20 >= 100 ? "sell" : "neutral") : "neutral",
    (v) => v.toFixed(0)
  );
  pushSig(
    "Williams %R",
    "osc",
    willR,
    willR !== null ? (willR <= -80 ? "buy" : willR >= -20 ? "sell" : "neutral") : "neutral"
  );
  pushSig(
    "MACD (12,26)",
    "osc",
    macdLine,
    macdCross === "bull" ? "buy" : macdCross === "bear" ? "sell" : "neutral",
    (v) => v.toPrecision(3)
  );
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

  // Individual indicator badges for popover
  const indicatorBadges: ScreenerIndicatorBadge[] = [
    {
      id: "ema",
      label: "EMA",
      state: emaTrend === "bullish" ? "bull" : emaTrend === "bearish" ? "bear" : "neutral",
    },
    {
      id: "supertrend",
      label: "SuperTrend",
      state: superTrendDir === "bull" ? "bull" : superTrendDir === "bear" ? "bear" : "neutral",
    },
    {
      id: "vwap",
      label: "VWAP",
      state: aboveVwap === null ? "neutral" : aboveVwap ? "bull" : "bear",
    },
    {
      id: "adx",
      label: "ADX/DI",
      state:
        adx14 === null || adx14 < 18 || plusDI === null || minusDI === null
          ? "neutral"
          : plusDI >= minusDI
            ? "bull"
            : "bear",
      value: adx14 !== null ? adx14.toFixed(0) : undefined,
    },
    {
      id: "macd",
      label: "MACD",
      state: macdCross === "bull" ? "bull" : macdCross === "bear" ? "bear" : "neutral",
    },
    {
      id: "rsi",
      label: "RSI",
      state:
        rsi14 === null
          ? "neutral"
          : rsi14 > 75
            ? "bear"
            : rsi14 < 25
              ? "bull"
              : rsi14 >= 52
                ? "bull"
                : rsi14 <= 48
                  ? "bear"
                  : "neutral",
      value: rsi14 !== null ? rsi14.toFixed(0) : undefined,
    },
    {
      id: "mfi",
      label: "MFI",
      state:
        mfi14 === null
          ? "neutral"
          : mfi14 < 25
            ? "bull"
            : mfi14 > 80
              ? "bear"
              : mfi14 >= 55
                ? "bull"
                : "bear",
      value: mfi14 !== null ? mfi14.toFixed(0) : undefined,
    },
    {
      id: "rvol",
      label: "RVOL",
      state: rvol !== null && rvol >= 1.5 ? "bull" : "neutral",
      value: rvol !== null ? `${rvol.toFixed(1)}x` : undefined,
    },
    {
      id: "cmf",
      label: "CMF",
      state:
        cmf20 === null
          ? "neutral"
          : cmf20 > 0.05
            ? "bull"
            : cmf20 < -0.05
              ? "bear"
              : "neutral",
      value: cmf20 !== null ? cmf20.toFixed(2) : undefined,
    },
    {
      id: "bbsqz",
      label: "BB Sqz",
      state: bbSqueeze ? (superTrendDir === "bear" ? "bear" : "bull") : "neutral",
      value: bbSqueeze ? "SQZ" : undefined,
    },
  ];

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
    regime,
    hasVolume,
    superTrendDir,
    vwap,
    aboveVwap,
    plusDI,
    minusDI,
    macdHist,
    macdHistSlope,
    stochRsi,
    mfi14,
    rvol,
    obvSlope,
    cmf20,
    keltnerSqueeze,
    exhaustionConflict,
    conflicts,
    pillars: {
      trend: {
        id: "trend",
        score: Math.round(trendScore),
        baseWeight: 0.35,
        activeWeight: Number(wTrend.toFixed(4)),
        available: true,
      },
      momentum: {
        id: "momentum",
        score: Math.round(momentumScore),
        baseWeight: 0.30,
        activeWeight: Number(wMom.toFixed(4)),
        available: true,
      },
      volume: {
        id: "volume",
        score: Math.round(volScore),
        baseWeight: 0.20,
        activeWeight: Number(wVol.toFixed(4)),
        available: hasVolume,
      },
      volatility: {
        id: "volatility",
        score: Math.round(volatilityScore),
        baseWeight: 0.15,
        activeWeight: Number(wVolat.toFixed(4)),
        available: true,
      },
    },
    indicatorBadges,
  };
}
