import type { KLineData } from "klinecharts";

let registered = false;

export const NATIVE_INDICATOR_MAP: Record<string, string> = {
  ma: "MA",
  ema: "EMA",
  sar: "SAR",
  psar: "SAR",
  macd: "MACD",
  kdj: "KDJ",
  cci: "CCI",
  williams: "WR",
  roc: "ROC",
  mom: "MTM",
  bollinger: "BOLL",
  vol: "VOL",
  obv: "OBV",
  pvt: "PVT",
};

function calcSMA(values: number[], period: number): Array<number | undefined> {
  const n = Math.max(1, Math.round(period));
  return values.map((_, i) => {
    if (i < n - 1) return undefined;
    let sum = 0;
    for (let j = 0; j < n; j++) sum += values[i - j];
    return sum / n;
  });
}

function calcEMA(values: number[], period: number): number[] {
  const n = Math.max(1, Math.round(period));
  const k = 2 / (n + 1);
  const out: number[] = [];
  let prev = values[0] ?? 0;
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[i] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function calcATR(dataList: KLineData[], period: number): Array<number | undefined> {
  const n = Math.max(1, Math.round(period));
  const trs: number[] = [];
  return dataList.map((d, i) => {
    let tr = d.high - d.low;
    if (i > 0) {
      const pc = dataList[i - 1].close;
      tr = Math.max(tr, Math.abs(d.high - pc), Math.abs(d.low - pc));
    }
    trs.push(tr);
    if (i < n - 1) return undefined;
    let sum = 0;
    for (let j = 0; j < n; j++) sum += trs[i - j];
    return sum / n;
  });
}

export async function ensureCustomChartRegistrations(): Promise<void> {
  if (registered) return;
  const kc = await import("klinecharts");
  registered = true;

  // ── 1. Custom Indicators ─────────────────────────────────────────────────
  kc.registerIndicator({
    name: "MX_SMA",
    shortName: "SMA",
    series: "price",
    calcParams: [50],
    figures: [{ key: "sma", title: "SMA: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Math.round(Number(indicator.calcParams[0]) || 50));
      const vals = calcSMA(
        dataList.map((d) => d.close),
        period
      );
      return vals.map((sma) => (sma === undefined ? {} : { sma }));
    },
  });

  kc.registerIndicator({
    name: "MX_BBI",
    shortName: "BBI",
    series: "price",
    calcParams: [10],
    figures: [{ key: "bbi", title: "BBI: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Math.round(Number(indicator.calcParams[0]) || 10));
      const periods = [
        Math.max(1, Math.round(period * 0.3)),
        Math.max(2, Math.round(period * 0.6)),
        Math.max(4, Math.round(period * 1.2)),
        Math.max(8, Math.round(period * 2.4)),
      ];
      const closes = dataList.map((d) => d.close);
      const mas = periods.map((p) => calcSMA(closes, p));
      return dataList.map((_, i) => {
        const vals = mas.map((m) => m[i]);
        if (vals.some((v) => v === undefined)) return {};
        const avg = vals.reduce((acc: number, v) => acc + Number(v), 0) / 4;
        return { bbi: avg };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_WMA",
    shortName: "WMA",
    series: "price",
    calcParams: [20],
    figures: [{ key: "wma", title: "WMA: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Number(indicator.calcParams[0]) || 20);
      return dataList.map((_, i) => {
        if (i < period - 1) return {};
        let sum = 0;
        let wsum = 0;
        for (let j = 0; j < period; j++) {
          const w = period - j;
          sum += dataList[i - j].close * w;
          wsum += w;
        }
        return { wma: sum / wsum };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_ICHIMOKU",
    shortName: "ICH",
    series: "price",
    calcParams: [9, 26, 52],
    figures: [
      { key: "tenkan", title: "Tenkan: ", type: "line" },
      { key: "kijun", title: "Kijun: ", type: "line" },
      { key: "senkouA", title: "SpanA: ", type: "line" },
      { key: "senkouB", title: "SpanB: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const p1 = Math.max(1, Number(indicator.calcParams[0]) || 9);
      const p2 = Math.max(1, Number(indicator.calcParams[1]) || 26);
      const p3 = Math.max(1, Number(indicator.calcParams[2]) || 52);
      const mid = (idx: number, len: number) => {
        if (idx < len - 1) return undefined;
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = 0; j < len; j++) {
          hi = Math.max(hi, dataList[idx - j].high);
          lo = Math.min(lo, dataList[idx - j].low);
        }
        return (hi + lo) / 2;
      };
      return dataList.map((_, i) => {
        const tenkan = mid(i, p1);
        const kijun = mid(i, p2);
        const senkouA = tenkan !== undefined && kijun !== undefined ? (tenkan + kijun) / 2 : undefined;
        const senkouB = mid(i, p3);
        return { tenkan, kijun, senkouA, senkouB };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_SUPERTREND",
    shortName: "SUPERT",
    series: "price",
    calcParams: [10, 3],
    figures: [{ key: "supertrend", title: "ST: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Number(indicator.calcParams[0]) || 10);
      const mult = Number(indicator.calcParams[1]) || 3;
      const atrs = calcATR(dataList, period);
      const out: Array<{ supertrend?: number }> = [];
      let upper = 0;
      let lower = 0;
      let trend = 1;
      for (let i = 0; i < dataList.length; i++) {
        const atrVal = atrs[i];
        if (atrVal === undefined) {
          out.push({});
          continue;
        }
        const hl2 = (dataList[i].high + dataList[i].low) / 2;
        const basicUpper = hl2 + mult * atrVal;
        const basicLower = hl2 - mult * atrVal;
        if (i === period - 1) {
          upper = basicUpper;
          lower = basicLower;
          trend = dataList[i].close >= hl2 ? 1 : -1;
        } else {
          const prevClose = dataList[i - 1].close;
          upper = basicUpper < upper || prevClose > upper ? basicUpper : upper;
          lower = basicLower > lower || prevClose < lower ? basicLower : lower;
          if (trend === 1 && dataList[i].close < lower) trend = -1;
          else if (trend === -1 && dataList[i].close > upper) trend = 1;
        }
        out.push({ supertrend: trend === 1 ? lower : upper });
      }
      return out;
    },
  });

  kc.registerIndicator({
    name: "MX_KELTNER",
    shortName: "KC",
    series: "price",
    calcParams: [20, 2],
    figures: [
      { key: "upper", title: "UP: ", type: "line" },
      { key: "mid", title: "MID: ", type: "line" },
      { key: "lower", title: "DN: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Number(indicator.calcParams[0]) || 20);
      const mult = Number(indicator.calcParams[1]) || 2;
      const closes = dataList.map((d) => d.close);
      const mids = calcEMA(closes, period);
      const atrs = calcATR(dataList, period);
      return dataList.map((_, i) => {
        const atrVal = atrs[i];
        if (atrVal === undefined) return {};
        return {
          upper: mids[i] + mult * atrVal,
          mid: mids[i],
          lower: mids[i] - mult * atrVal,
        };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_DONCHIAN",
    shortName: "DON",
    series: "price",
    calcParams: [20],
    figures: [
      { key: "upper", title: "HI: ", type: "line" },
      { key: "mid", title: "MID: ", type: "line" },
      { key: "lower", title: "LO: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Number(indicator.calcParams[0]) || 20);
      return dataList.map((_, i) => {
        if (i < period - 1) return {};
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = 0; j < period; j++) {
          hi = Math.max(hi, dataList[i - j].high);
          lo = Math.min(lo, dataList[i - j].low);
        }
        return { upper: hi, mid: (hi + lo) / 2, lower: lo };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_ATR",
    shortName: "ATR",
    series: "normal",
    calcParams: [14],
    figures: [{ key: "atr", title: "ATR: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Number(indicator.calcParams[0]) || 14);
      const atrs = calcATR(dataList, period);
      return atrs.map((atr) => ({ atr }));
    },
  });

  kc.registerIndicator({
    name: "MX_VWAP",
    shortName: "VWAP",
    series: "price",
    calcParams: [],
    figures: [{ key: "vwap", title: "VWAP: ", type: "line" }],
    calc: (dataList) => {
      let cumPV = 0;
      let cumV = 0;
      return dataList.map((d) => {
        const tp = (d.high + d.low + d.close) / 3;
        const v = d.volume ?? 0;
        cumPV += tp * v;
        cumV += v;
        return { vwap: cumV > 0 ? cumPV / cumV : tp };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_RSI",
    shortName: "RSI",
    series: "normal",
    calcParams: [14, 70, 30],
    figures: [
      { key: "rsi", title: "RSI: ", type: "line" },
      { key: "ob", title: "OB: ", type: "line" },
      { key: "os", title: "OS: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Math.round(Number(indicator.calcParams[0]) || 14));
      const ob = Number(indicator.calcParams[1] ?? 70);
      const os = Number(indicator.calcParams[2] ?? 30);
      const gains: number[] = [0];
      const losses: number[] = [0];
      return dataList.map((d, i) => {
        if (i === 0) return { ob, os };
        const diff = d.close - dataList[i - 1].close;
        gains.push(diff > 0 ? diff : 0);
        losses.push(diff < 0 ? -diff : 0);
        if (i < period) return { ob, os };
        let avgGain = 0;
        let avgLoss = 0;
        for (let j = 0; j < period; j++) {
          avgGain += gains[i - j];
          avgLoss += losses[i - j];
        }
        avgGain /= period;
        avgLoss /= period;
        const val = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
        return { rsi: val, ob, os };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_STOCH",
    shortName: "STOCH",
    series: "normal",
    calcParams: [14, 3, 3],
    figures: [
      { key: "k", title: "%K: ", type: "line" },
      { key: "d", title: "%D: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const kPeriod = Math.max(1, Number(indicator.calcParams[0]) || 14);
      const dPeriod = Math.max(1, Number(indicator.calcParams[1]) || 3);
      const smooth = Math.max(1, Number(indicator.calcParams[2]) || 3);
      const rawK: number[] = dataList.map((bar, i) => {
        const start = Math.max(0, i - kPeriod + 1);
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = start; j <= i; j++) {
          hi = Math.max(hi, dataList[j].high);
          lo = Math.min(lo, dataList[j].low);
        }
        return hi === lo ? 50 : ((bar.close - lo) / (hi - lo)) * 100;
      });
      const smoothedK = calcSMA(rawK, smooth).map((v, i) => v ?? rawK[i]);
      const dVals = calcSMA(smoothedK, dPeriod);
      return dataList.map((_, i) => (i < kPeriod - 1 ? {} : { k: smoothedK[i], d: dVals[i] }));
    },
  });

  kc.registerIndicator({
    name: "MX_ADX",
    shortName: "ADX",
    series: "normal",
    calcParams: [14],
    figures: [{ key: "adx", title: "ADX: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Number(indicator.calcParams[0]) || 14);
      const dxList: number[] = [];
      for (let i = 0; i < dataList.length; i++) {
        if (i === 0) {
          dxList.push(0);
          continue;
        }
        const up = dataList[i].high - dataList[i - 1].high;
        const down = dataList[i - 1].low - dataList[i].low;
        const plusDM = up > down && up > 0 ? up : 0;
        const minusDM = down > up && down > 0 ? down : 0;
        const sum = plusDM + minusDM;
        dxList.push(sum === 0 ? 0 : (Math.abs(plusDM - minusDM) / sum) * 100);
      }
      const adx = calcEMA(dxList, period);
      return dataList.map((_, i) => (i < period ? {} : { adx: adx[i] }));
    },
  });

  kc.registerIndicator({
    name: "MX_AROON",
    shortName: "AROON",
    series: "normal",
    calcParams: [25],
    figures: [
      { key: "up", title: "Up: ", type: "line" },
      { key: "down", title: "Dn: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Number(indicator.calcParams[0]) || 25);
      return dataList.map((_, i) => {
        if (i < period) return {};
        let hiIdx = i;
        let loIdx = i;
        for (let j = i - period; j <= i; j++) {
          if (dataList[j].high >= dataList[hiIdx].high) hiIdx = j;
          if (dataList[j].low <= dataList[loIdx].low) loIdx = j;
        }
        return {
          up: ((period - (i - hiIdx)) / period) * 100,
          down: ((period - (i - loIdx)) / period) * 100,
        };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_TSI",
    shortName: "TSI",
    series: "normal",
    calcParams: [25, 13],
    figures: [{ key: "tsi", title: "TSI: ", type: "line" }],
    calc: (dataList, indicator) => {
      const longP = Math.max(1, Number(indicator.calcParams[0]) || 25);
      const shortP = Math.max(1, Number(indicator.calcParams[1]) || 13);
      const mom = dataList.map((d, i) => (i === 0 ? 0 : d.close - dataList[i - 1].close));
      const absMom = mom.map(Math.abs);
      const s1 = calcEMA(calcEMA(mom, longP), shortP);
      const s2 = calcEMA(calcEMA(absMom, longP), shortP);
      return dataList.map((_, i) => (s2[i] === 0 ? {} : { tsi: (s1[i] / s2[i]) * 100 }));
    },
  });

  kc.registerIndicator({
    name: "MX_UO",
    shortName: "UO",
    series: "normal",
    calcParams: [7, 14, 28],
    figures: [{ key: "uo", title: "UO: ", type: "line" }],
    calc: (dataList, indicator) => {
      const p1 = Math.max(1, Number(indicator.calcParams[0]) || 7);
      const p2 = Math.max(1, Number(indicator.calcParams[1]) || 14);
      const p3 = Math.max(1, Number(indicator.calcParams[2]) || 28);
      const bp: number[] = [];
      const tr: number[] = [];
      dataList.forEach((d, i) => {
        const pc = i > 0 ? dataList[i - 1].close : d.open;
        const tl = Math.min(d.low, pc);
        const th = Math.max(d.high, pc);
        bp.push(d.close - tl);
        tr.push(Math.max(1e-9, th - tl));
      });
      const avg = (idx: number, len: number) => {
        let sb = 0;
        let st = 0;
        for (let j = 0; j < len; j++) {
          sb += bp[idx - j];
          st += tr[idx - j];
        }
        return sb / Math.max(1e-9, st);
      };
      return dataList.map((_, i) =>
        i < p3 ? {} : { uo: (100 * (4 * avg(i, p1) + 2 * avg(i, p2) + avg(i, p3))) / 7 }
      );
    },
  });

  kc.registerIndicator({
    name: "MX_CMF",
    shortName: "CMF",
    series: "normal",
    calcParams: [20],
    figures: [{ key: "cmf", title: "CMF: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Number(indicator.calcParams[0]) || 20);
      const mfv = dataList.map((d) => {
        const rng = d.high - d.low;
        const mult = rng === 0 ? 0 : (d.close - d.low - (d.high - d.close)) / rng;
        return mult * (d.volume ?? 0);
      });
      return dataList.map((_, i) => {
        if (i < period - 1) return {};
        let smfv = 0;
        let svol = 0;
        for (let j = 0; j < period; j++) {
          smfv += mfv[i - j];
          svol += dataList[i - j].volume ?? 0;
        }
        return { cmf: svol === 0 ? 0 : smfv / svol };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_MFI",
    shortName: "MFI",
    series: "normal",
    calcParams: [14],
    figures: [{ key: "mfi", title: "MFI: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(1, Number(indicator.calcParams[0]) || 14);
      const tps = dataList.map((d) => (d.high + d.low + d.close) / 3);
      return dataList.map((_d, i) => {
        if (i < period) return {};
        let pos = 0;
        let neg = 0;
        for (let j = i - period + 1; j <= i; j++) {
          const mf = tps[j] * (dataList[j].volume ?? 0);
          if (tps[j] >= tps[j - 1]) pos += mf;
          else neg += mf;
        }
        return { mfi: neg === 0 ? 100 : 100 - 100 / (1 + pos / neg) };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_DELTA",
    shortName: "DELTA",
    series: "normal",
    calcParams: [],
    figures: [{ key: "delta", title: "Delta: ", type: "bar" }],
    calc: (dataList) =>
      dataList.map((d) => {
        const v = d.volume ?? 0;
        const delta = d.close >= d.open ? v : -v;
        return { delta };
      }),
  });

  kc.registerIndicator({
    name: "MX_PIVOT",
    shortName: "PIVOT",
    series: "price",
    calcParams: [],
    figures: [
      { key: "p", title: "P: ", type: "line" },
      { key: "r1", title: "R1: ", type: "line" },
      { key: "s1", title: "S1: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as { type?: string } | undefined;
      const mode = ext?.type ?? "classic";
      return dataList.map((_, i) => {
        if (i === 0) return {};
        const prev = dataList[i - 1];
        const range = prev.high - prev.low;
        const p = (prev.high + prev.low + prev.close) / 3;
        if (mode === "fibonacci") {
          return { p, r1: p + 0.382 * range, s1: p - 0.382 * range };
        }
        if (mode === "camarilla") {
          return {
            p,
            r1: prev.close + (range * 1.1) / 12,
            s1: prev.close - (range * 1.1) / 12,
          };
        }
        return { p, r1: 2 * p - prev.low, s1: 2 * p - prev.high };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_CANDLE_PATTERNS",
    shortName: "CANDLE",
    series: "price",
    calcParams: [],
    figures: [{ key: "signal", title: "Pattern: ", type: "circle" }],
    calc: (dataList) =>
      dataList.map((d, i) => {
        const body = Math.abs(d.close - d.open);
        const range = Math.max(1e-9, d.high - d.low);
        const lowerShadow = Math.min(d.open, d.close) - d.low;
        const isPin = lowerShadow > body * 2 && body / range < 0.35;
        const isEngulf =
          i > 0 &&
          d.close > d.open &&
          dataList[i - 1].close < dataList[i - 1].open &&
          d.close >= dataList[i - 1].open &&
          d.open <= dataList[i - 1].close;
        return isPin || isEngulf ? { signal: d.low } : {};
      }),
  });

  kc.registerIndicator({
    name: "MX_VOLUME_PROFILE",
    shortName: "VP",
    series: "price",
    calcParams: [50, 24],
    figures: [{ key: "poc", title: "POC: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(5, Number(indicator.calcParams[0]) || 50);
      const binsCount = Math.max(4, Math.min(200, Number(indicator.calcParams[1]) || 24));
      return dataList.map((_, i) => {
        if (i < period - 1) return {};
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = i - period + 1; j <= i; j++) {
          hi = Math.max(hi, dataList[j].high);
          lo = Math.min(lo, dataList[j].low);
        }
        if (hi <= lo) return { poc: dataList[i].close };
        const bins = new Float64Array(binsCount);
        const step = (hi - lo) / binsCount;
        for (let j = i - period + 1; j <= i; j++) {
          const tp = (dataList[j].high + dataList[j].low + dataList[j].close) / 3;
          const idx = Math.min(binsCount - 1, Math.max(0, Math.floor((tp - lo) / step)));
          bins[idx] += dataList[j].volume ?? 0;
        }
        let maxIdx = 0;
        for (let b = 1; b < binsCount; b++) {
          if (bins[b] > bins[maxIdx]) maxIdx = b;
        }
        return { poc: lo + (maxIdx + 0.5) * step };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_SESSION_VP",
    shortName: "SVP",
    series: "price",
    calcParams: [],
    figures: [{ key: "poc", title: "Session POC: ", type: "line" }],
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as { session?: string } | undefined;
      const session = ext?.session ?? "day";
      const bucketKey = (ts: number) => {
        const d = new Date(ts);
        if (session === "month") return `${d.getUTCFullYear()}-${d.getUTCMonth()}`;
        if (session === "week") {
          const day = d.getUTCDay();
          const start = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day));
          return start.toISOString().slice(0, 10);
        }
        return d.toISOString().slice(0, 10);
      };
      let currentKey = "";
      let maxVol = -1;
      let poc = 0;
      return dataList.map((d) => {
        const k = bucketKey(d.timestamp);
        const v = d.volume ?? 0;
        const tp = (d.high + d.low + d.close) / 3;
        if (k !== currentKey) {
          currentKey = k;
          maxVol = v;
          poc = tp;
        } else if (v >= maxVol) {
          maxVol = v;
          poc = tp;
        }
        return { poc };
      });
    },
  });

  // Dynamic Custom Script Indicator (reads extendData.series)
  kc.registerIndicator({
    name: "MX_CUSTOM_SCRIPT",
    shortName: "SCRIPT",
    series: "normal",
    calcParams: [],
    figures: [{ key: "s0", title: "V0: ", type: "line" }],
    regenerateFigures: (_params: unknown[]) => [],
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as
        | {
            series?: Array<{
              name: string;
              color: string;
              width: number;
              style?: "solid" | "dashed" | "histogram";
              values: Array<number | null>;
            }>;
            timestamps?: number[];
          }
        | undefined;
      const seriesList = ext?.series ?? [];
      const tsList = ext?.timestamps;
      if (seriesList.length > 0) {
        indicator.figures = seriesList.map((s, idx) => ({
          key: `s${idx}`,
          title: `${s.name}: `,
          type: s.style === "histogram" ? "bar" : "line",
          baseValue: s.style === "histogram" ? 0 : undefined,
          styles: () => ({
            style: s.style === "dashed" ? "dashed" : "solid",
            dashedValue: [6, 4],
            color: s.color || "#7c3aed",
            size: s.width || 2,
          }),
        }));
      }
      const timeIndexMap =
        Array.isArray(tsList) && tsList.length > 0
          ? new Map<number, number>(tsList.map((t, i) => [t, i]))
          : null;
      return dataList.map((d, idx) => {
        const row: Record<string, number | undefined> = {};
        seriesList.forEach((s, sIdx) => {
          const mappedIdx = timeIndexMap?.get(d.timestamp);
          const fallbackIdx = idx - (dataList.length - s.values.length);
          const srcIdx = mappedIdx !== undefined ? mappedIdx : fallbackIdx;
          const v = srcIdx >= 0 && srcIdx < s.values.length ? s.values[srcIdx] : undefined;
          if (v !== null && v !== undefined && Number.isFinite(v)) {
            row[`s${sIdx}`] = v;
          }
        });
        return row;
      });
    },
  });

  // Comparison Symbol Overlay (% price change normalized on separate pane)
  kc.registerIndicator({
    name: "MX_COMPARE",
    shortName: "CMP",
    series: "normal",
    calcParams: [],
    figures: [{ key: "pct", title: "%: ", type: "line" }],
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as
        | { symbol?: string; color?: string; pointsByTime?: Record<number, number> }
        | undefined;
      if (ext?.symbol) {
        indicator.shortName = ext.symbol;
      }
      const map = ext?.pointsByTime ?? {};
      let basePrice: number | null = null;
      return dataList.map((d) => {
        const p = map[d.timestamp];
        if (p === undefined) return {};
        if (basePrice === null && p > 0) basePrice = p;
        if (!basePrice) return {};
        return { pct: ((p - basePrice) / basePrice) * 100 };
      });
    },
  });

  // ── 2. Custom Overlays ───────────────────────────────────────────────────
  kc.registerOverlay({
    name: "aiZone",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ext = (overlay.extendData || {}) as {
        label?: string;
        type?: string;
        color?: string;
      };
      const color = ext.color || "#7c3aed";
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const width = Math.max(24, Math.abs(p2.x - p1.x));
      const height = Math.max(8, Math.abs(p2.y - p1.y));
      return [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: {
            style: "stroke_fill",
            color: `${color}26`,
            borderColor: color,
            borderSize: 1,
          },
        },
        {
          type: "text",
          attrs: {
            x: x + 6,
            y: y + 4,
            text: `${ext.type ? `[${ext.type}] ` : ""}${ext.label || "AI Zone"}`,
          },
          styles: {
            style: "fill",
            color,
            size: 11,
            backgroundColor: "transparent",
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "priceRange",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const width = Math.abs(p2.x - p1.x);
      const height = Math.abs(p2.y - p1.y);
      const v1 = overlay.points[0]?.value ?? 0;
      const v2 = overlay.points[1]?.value ?? 0;
      const diff = v2 - v1;
      const pct = v1 !== 0 ? (diff / v1) * 100 : 0;
      const color = diff >= 0 ? "#22c55e" : "#ef4444";
      return [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: {
            style: "stroke_fill",
            color: `${color}22`,
            borderColor: color,
            borderSize: 1,
          },
        },
        {
          type: "text",
          attrs: {
            x: x + 6,
            y: y + 6,
            text: `${diff >= 0 ? "+" : ""}${diff.toFixed(2)} (${pct.toFixed(2)}%)`,
          },
          styles: {
            style: "fill",
            color,
            size: 11,
            backgroundColor: "rgba(19,19,21,0.85)",
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "longShortPosition",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const width = Math.max(40, Math.abs(p2.x - p1.x));
      const isLong = (overlay.points[1]?.value ?? 0) >= (overlay.points[0]?.value ?? 0);
      const entryY = p1.y;
      const targetY = p2.y;
      const riskHeight = Math.max(16, Math.abs(targetY - entryY) * 0.5);
      const stopY = isLong ? entryY + riskHeight : entryY - riskHeight;
      return [
        {
          type: "rect",
          attrs: {
            x,
            y: Math.min(entryY, targetY),
            width,
            height: Math.abs(targetY - entryY),
          },
          styles: {
            style: "stroke_fill",
            color: "rgba(34, 197, 94, 0.18)",
            borderColor: "#22c55e",
            borderSize: 1,
          },
        },
        {
          type: "rect",
          attrs: {
            x,
            y: Math.min(entryY, stopY),
            width,
            height: Math.abs(stopY - entryY),
          },
          styles: {
            style: "stroke_fill",
            color: "rgba(239, 68, 68, 0.18)",
            borderColor: "#ef4444",
            borderSize: 1,
          },
        },
        {
          type: "text",
          attrs: { x: x + 6, y: entryY - 6, text: isLong ? "LONG 2:1" : "SHORT 2:1" },
          styles: { style: "fill", color: "#eaeaea", size: 11, backgroundColor: "transparent" },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "rectZone",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const color = (overlay.styles as { line?: { color?: string } } | undefined)?.line?.color || "#7c3aed";
      return [
        {
          type: "rect",
          attrs: {
            x: Math.min(p1.x, p2.x),
            y: Math.min(p1.y, p2.y),
            width: Math.max(2, Math.abs(p2.x - p1.x)),
            height: Math.max(2, Math.abs(p2.y - p1.y)),
          },
          styles: {
            style: "stroke_fill",
            color: `${color}24`,
            borderColor: color,
            borderSize: 1,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "elliottWave",
    totalStep: 6,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates }) => {
      if (coordinates.length < 2) return [];
      const figures: any[] = [
        {
          type: "line",
          attrs: { coordinates },
          styles: { color: "#7c3aed", size: 2 },
        },
      ];
      coordinates.forEach((c, idx) => {
        figures.push({
          type: "text",
          attrs: { x: c.x - 4, y: c.y - 12, text: `(${idx + 1})` },
          styles: { style: "fill", color: "#a855f7", size: 11, backgroundColor: "transparent" },
        });
      });
      return figures;
    },
  });
}

export function resolveIndicatorRegistration(defId: string): {
  kcName: string;
  calcParams: number[];
} {
  if (NATIVE_INDICATOR_MAP[defId]) {
    return { kcName: NATIVE_INDICATOR_MAP[defId], calcParams: [] };
  }
  const map: Record<string, string> = {
    sma: "MX_SMA",
    bbi: "MX_BBI",
    rsi: "MX_RSI",
    wma: "MX_WMA",
    ichimoku: "MX_ICHIMOKU",
    supertrend: "MX_SUPERTREND",
    "keltner-trend": "MX_KELTNER",
    keltner: "MX_KELTNER",
    "donchian-trend": "MX_DONCHIAN",
    donchian: "MX_DONCHIAN",
    atr: "MX_ATR",
    vwap: "MX_VWAP",
    stochastic: "MX_STOCH",
    adx: "MX_ADX",
    aroon: "MX_AROON",
    tsi: "MX_TSI",
    ultimate: "MX_UO",
    cmf: "MX_CMF",
    "cmf-vol": "MX_CMF",
    mfi: "MX_MFI",
    delta: "MX_DELTA",
    pivot: "MX_PIVOT",
    candlestick: "MX_CANDLE_PATTERNS",
    "volume-profile": "MX_VOLUME_PROFILE",
    vrp: "MX_VOLUME_PROFILE",
    "session-vp": "MX_SESSION_VP",
  };
  return { kcName: map[defId] ?? "MA", calcParams: [] };
}

export function resolveCalcParams(
  defId: string,
  rawNumericParams: number[],
  paramsMap?: Record<string, number | string | boolean>
): number[] {
  if (defId === "sar" || defId === "psar") {
    const step = Number(paramsMap?.step ?? rawNumericParams[0] ?? 2);
    const max = Number(paramsMap?.max ?? rawNumericParams[1] ?? 20);
    return [step, step, max];
  }
  if (defId === "roc" || defId === "mom") {
    const period = Math.max(1, Number(paramsMap?.period ?? rawNumericParams[0] ?? 12));
    return [period, Math.max(2, Math.round(period / 2))];
  }
  if (defId === "obv") {
    return [Math.max(1, Number(paramsMap?.maPeriod ?? rawNumericParams[0] ?? 30))];
  }
  if (defId === "volume-profile") {
    const period = Math.max(5, Number(paramsMap?.period ?? rawNumericParams[0] ?? 50));
    return [period, 24];
  }
  return rawNumericParams;
}
