import type { KLineData } from "klinecharts";

let registered = false;

export const NATIVE_INDICATOR_MAP: Record<string, string> = {
  ma: "MA",
  ema: "EMA",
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

function calcWMA(values: Array<number | undefined>, period: number): Array<number | undefined> {
  const n = Math.max(1, Math.round(period));
  return values.map((_, i) => {
    if (i < n - 1) return undefined;
    let sum = 0;
    let wsum = 0;
    for (let j = 0; j < n; j++) {
      const v = values[i - j];
      if (v === undefined || !Number.isFinite(v)) return undefined;
      const w = n - j;
      sum += v * w;
      wsum += w;
    }
    return wsum > 0 ? sum / wsum : undefined;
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
      const vals = calcWMA(
        dataList.map((d) => d.close),
        period
      );
      return vals.map((wma) => (wma === undefined ? {} : { wma }));
    },
  });

  kc.registerIndicator({
    name: "MX_HMA",
    shortName: "HMA",
    series: "price",
    calcParams: [16],
    figures: [{ key: "hma", title: "HMA: ", type: "line" }],
    calc: (dataList, indicator) => {
      const period = Math.max(2, Math.round(Number(indicator.calcParams[0]) || 16));
      const closes = dataList.map((d) => d.close);
      const half = calcWMA(closes, Math.max(1, Math.floor(period / 2)));
      const full = calcWMA(closes, period);
      const diff = closes.map((_, i) =>
        half[i] !== undefined && full[i] !== undefined ? 2 * half[i]! - full[i]! : undefined
      );
      const hull = calcWMA(diff, Math.max(1, Math.round(Math.sqrt(period))));
      return hull.map((hma) => (hma === undefined ? {} : { hma }));
    },
  });

  kc.registerIndicator({
    name: "MX_STOCHRSI",
    shortName: "SRSI",
    calcParams: [14, 14, 3, 3],
    figures: [
      { key: "k", title: "%K: ", type: "line" },
      { key: "d", title: "%D: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const rsiP = Math.max(2, Math.round(Number(indicator.calcParams[0]) || 14));
      const stochP = Math.max(2, Math.round(Number(indicator.calcParams[1]) || 14));
      const kP = Math.max(1, Math.round(Number(indicator.calcParams[2]) || 3));
      const dP = Math.max(1, Math.round(Number(indicator.calcParams[3]) || 3));

      // Compute RSI series cleanly
      const rsiVals: Array<number | undefined> = new Array(dataList.length).fill(undefined);
      let avgG = 0;
      let avgL = 0;
      for (let i = 1; i < dataList.length; i++) {
        const diff = dataList[i].close - dataList[i - 1].close;
        const gain = diff > 0 ? diff : 0;
        const loss = diff < 0 ? -diff : 0;
        if (i <= rsiP) {
          avgG += gain / rsiP;
          avgL += loss / rsiP;
          if (i === rsiP) {
            rsiVals[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
          }
        } else {
          avgG = (avgG * (rsiP - 1) + gain) / rsiP;
          avgL = (avgL * (rsiP - 1) + loss) / rsiP;
          rsiVals[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
        }
      }

      const rawK: Array<number | undefined> = rsiVals.map((r, i) => {
        if (r === undefined || i < rsiP + stochP - 1) return undefined;
        let minR = Infinity;
        let maxR = -Infinity;
        for (let j = 0; j < stochP; j++) {
          const rv = rsiVals[i - j];
          if (rv === undefined) return undefined;
          if (rv < minR) minR = rv;
          if (rv > maxR) maxR = rv;
        }
        return maxR === minR ? 50 : ((r - minR) / (maxR - minR)) * 100;
      });

      const smooth = (arr: Array<number | undefined>, n: number) =>
        arr.map((_, i) => {
          let sum = 0;
          let cnt = 0;
          for (let j = 0; j < n && i - j >= 0; j++) {
            const v = arr[i - j];
            if (v !== undefined) {
              sum += v;
              cnt++;
            }
          }
          return cnt === n ? sum / cnt : undefined;
        });

      const kVals = smooth(rawK, kP);
      const dVals = smooth(kVals, dP);
      return dataList.map((_, i) => ({ k: kVals[i], d: dVals[i] }));
    },
  });

  kc.registerIndicator({
    name: "MX_CHANDELIER",
    shortName: "CE",
    series: "price",
    calcParams: [22, 3],
    figures: [
      { key: "longStop", title: "Long Exit: ", type: "line" },
      { key: "shortStop", title: "Short Exit: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const period = Math.max(2, Math.round(Number(indicator.calcParams[0]) || 22));
      const mult = Number(indicator.calcParams[1]) || 3;
      const atrs = calcATR(dataList, period);
      return dataList.map((_, i) => {
        const a = atrs[i];
        if (a === undefined || i < period - 1) return {};
        let hi = -Infinity;
        let lo = Infinity;
        for (let j = 0; j < period; j++) {
          if (dataList[i - j].high > hi) hi = dataList[i - j].high;
          if (dataList[i - j].low < lo) lo = dataList[i - j].low;
        }
        return {
          longStop: hi - mult * a,
          shortStop: lo + mult * a,
        };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_KEY_LEVELS",
    shortName: "KEY",
    series: "price",
    calcParams: [20],
    figures: [
      { key: "resistance", title: "Resistance: ", type: "line" },
      { key: "support", title: "Support: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const n = Math.max(5, Math.round(Number(indicator.calcParams[0]) || 20));
      return dataList.map((_, i) => {
        const winStart = Math.max(0, i - n + 1);
        let res = -Infinity;
        let sup = Infinity;
        for (let k = winStart; k <= i; k++) {
          if (dataList[k].high > res) res = dataList[k].high;
          if (dataList[k].low < sup) sup = dataList[k].low;
        }
        return i < 2 ? {} : { resistance: res, support: sup };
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
    name: "MX_SAR",
    shortName: "SAR",
    series: "price",
    calcParams: [2, 2, 20],
    figures: [
      {
        key: "sar",
        title: "SAR: ",
        type: "circle",
        styles: ({ data, indicator, defaultStyles }) => {
          const cur = data.current as { sar?: number; _mid?: number } | undefined;
          const sar = cur?.sar ?? 0;
          const mid = cur?._mid ?? sar;
          const circleStyle = indicator.styles?.circles?.[0] as
            | { color?: string; upColor?: string; downColor?: string }
            | undefined;
          const upColor =
            circleStyle?.upColor ||
            circleStyle?.color ||
            defaultStyles?.circles?.[0]?.upColor ||
            "#22c55e";
          const downColor =
            circleStyle?.downColor ||
            circleStyle?.color ||
            defaultStyles?.circles?.[0]?.downColor ||
            "#ef4444";
          return { color: sar <= mid ? upColor : downColor };
        },
      },
    ],
    calc: (dataList, indicator) => {
      if (dataList.length === 0) return [];
      const p0 = Number(indicator.calcParams[0] ?? 2);
      const p1 = Number(indicator.calcParams[1] ?? p0);
      const p2 = Number(indicator.calcParams[2] ?? 20);
      const startAf = Math.max(0.002, p0 >= 1 ? p0 / 100 : p0);
      const stepAf = Math.max(0.002, p1 >= 1 ? p1 / 100 : p1);
      const maxAf = Math.max(stepAf, p2 >= 1 ? p2 / 100 : p2);

      let af = startAf;
      let isUp = dataList.length > 1 ? dataList[1].close >= dataList[0].close : true;
      let sar = isUp ? dataList[0].low : dataList[0].high;
      let ep = isUp ? dataList[0].high : dataList[0].low;

      return dataList.map((d, i) => {
        const mid = (d.high + d.low) / 2;
        if (i === 0) {
          return { sar, _mid: mid };
        }
        const prev = dataList[i - 1];
        const prev2 = i >= 2 ? dataList[i - 2] : prev;
        let nextSar = sar + af * (ep - sar);

        if (isUp) {
          nextSar = Math.min(nextSar, prev.low, prev2.low);
          if (d.low < nextSar) {
            isUp = false;
            nextSar = ep;
            ep = d.low;
            af = startAf;
          } else if (d.high > ep) {
            ep = d.high;
            af = Math.min(maxAf, af + stepAf);
          }
        } else {
          nextSar = Math.max(nextSar, prev.high, prev2.high);
          if (d.high > nextSar) {
            isUp = true;
            nextSar = ep;
            ep = d.high;
            af = startAf;
          } else if (d.low < ep) {
            ep = d.low;
            af = Math.min(maxAf, af + stepAf);
          }
        }

        sar = nextSar;
        return { sar, _mid: mid };
      });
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
    draw: ({ ctx, bounding, indicator, yAxis }) => {
      const ob = Number(indicator.calcParams[1] ?? 70);
      const os = Number(indicator.calcParams[2] ?? 30);
      const yOb = yAxis.convertToPixel(ob);
      const yOs = yAxis.convertToPixel(os);
      const top = Math.min(yOb, yOs);
      const height = Math.abs(yOs - yOb);
      ctx.save();
      ctx.fillStyle = "rgba(124, 58, 237, 0.08)";
      ctx.fillRect(bounding.left, top, bounding.width, height);
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(239, 68, 68, 0.45)";
      ctx.beginPath();
      ctx.moveTo(bounding.left, yOb);
      ctx.lineTo(bounding.left + bounding.width, yOb);
      ctx.stroke();
      ctx.strokeStyle = "rgba(34, 197, 94, 0.45)";
      ctx.beginPath();
      ctx.moveTo(bounding.left, yOs);
      ctx.lineTo(bounding.left + bounding.width, yOs);
      ctx.stroke();
      ctx.restore();
      return false;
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
    figures: [
      {
        key: "delta",
        title: "Delta: ",
        type: "bar",
        styles: ({ data, indicator, defaultStyles }) => {
          const val = Number((data.current as { delta?: number } | undefined)?.delta ?? 0);
          const barStyle = indicator.styles?.bars?.[0];
          const up = barStyle?.upColor || defaultStyles?.bars?.[0]?.upColor || "#22c55e";
          const down = barStyle?.downColor || defaultStyles?.bars?.[0]?.downColor || "#ef4444";
          return { color: val >= 0 ? up : down };
        },
      },
    ],
    calc: (dataList) =>
      dataList.map((d) => {
        const v = d.volume ?? 0;
        const tbv =
          typeof (d as { takerBuyBaseVolume?: unknown }).takerBuyBaseVolume === "number"
            ? Number((d as { takerBuyBaseVolume?: number }).takerBuyBaseVolume)
            : undefined;
        const delta = tbv !== undefined && tbv >= 0 ? 2 * tbv - v : d.close >= d.open ? v : -v;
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
      { key: "r2", title: "R2: ", type: "line" },
      { key: "s2", title: "S2: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as { type?: string } | undefined;
      const mode = ext?.type ?? "classic";
      const computeLevels = (hi: number, lo: number, cl: number) => {
        const range = hi - lo;
        const p = mode === "woodie" ? (hi + lo + 2 * cl) / 4 : (hi + lo + cl) / 3;
        if (mode === "fibonacci") {
          return {
            p,
            r1: p + 0.382 * range,
            s1: p - 0.382 * range,
            r2: p + 0.618 * range,
            s2: p - 0.618 * range,
          };
        }
        if (mode === "camarilla") {
          return {
            p,
            r1: cl + (range * 1.1) / 12,
            s1: cl - (range * 1.1) / 12,
            r2: cl + (range * 1.1) / 6,
            s2: cl - (range * 1.1) / 6,
          };
        }
        return {
          p,
          r1: 2 * p - lo,
          s1: 2 * p - hi,
          r2: p + range,
          s2: p - range,
        };
      };

      // Group bars by UTC calendar day for stable daily pivot levels when multi-day data exists
      let curDay = "";
      let dayHi = -Infinity;
      let dayLo = Infinity;
      let dayClose = 0;
      let activeLevels: { p: number; r1: number; s1: number; r2: number; s2: number } | null = null;
      return dataList.map((d, i) => {
        const day = new Date(d.timestamp).toISOString().slice(0, 10);
        if (day !== curDay) {
          if (curDay) {
            activeLevels = computeLevels(dayHi, dayLo, dayClose);
          }
          curDay = day;
          dayHi = d.high;
          dayLo = d.low;
          dayClose = d.close;
        } else {
          dayHi = Math.max(dayHi, d.high);
          dayLo = Math.min(dayLo, d.low);
          dayClose = d.close;
        }
        if (activeLevels) return activeLevels;
        if (i === 0) return {};
        const prev = dataList[i - 1];
        return computeLevels(prev.high, prev.low, prev.close);
      });
    },
  });

  kc.registerIndicator({
    name: "MX_PIVOT_HL",
    shortName: "PVT HL",
    series: "price",
    calcParams: [5, 5],
    figures: [],
    calc: (dataList, indicator) => {
      const left = Math.max(2, Math.round(Number(indicator.calcParams[0]) || 5));
      const right = Math.max(2, Math.round(Number(indicator.calcParams[1]) || 5));
      return dataList.map((d, i) => {
        if (i < left || i + right >= dataList.length) return {};
        let isHi = true;
        let isLo = true;
        for (let k = i - left; k <= i + right; k++) {
          if (k === i) continue;
          if (dataList[k].high >= d.high) isHi = false;
          if (dataList[k].low <= d.low) isLo = false;
        }
        if (isHi) return { pivotHi: d.high };
        if (isLo) return { pivotLo: d.low };
        return {};
      });
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const result = (indicator.result ?? []) as Array<{ pivotHi?: number; pivotLo?: number }>;
      ctx.save();
      ctx.font = "bold 9px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const from = Math.max(0, range.from);
      const to = Math.min(result.length - 1, range.to);
      for (let i = from; i <= to; i++) {
        const item = result[i];
        if (!item) continue;
        const x = xAxis.convertToPixel(i);
        if (item.pivotHi !== undefined) {
          const y = yAxis.convertToPixel(item.pivotHi) - 10;
          ctx.fillStyle = "#ef4444";
          ctx.fillText(`▼ ${item.pivotHi.toPrecision(5)}`, x, y);
        }
        if (item.pivotLo !== undefined) {
          const y = yAxis.convertToPixel(item.pivotLo) + 10;
          ctx.fillStyle = "#22c55e";
          ctx.fillText(`▲ ${item.pivotLo.toPrecision(5)}`, x, y);
        }
      }
      ctx.restore();
      return false;
    },
  });

  // Baseline chart renderer (green above window baseline, red below)
  kc.registerIndicator({
    name: "MX_CHART_BASELINE",
    shortName: "",
    series: "price",
    calcParams: [],
    figures: [],
    calc: (dataList) => dataList.map((d) => ({ close: d.close })),
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as Array<{ close?: number }>;
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      if (to <= from) return true;
      const baseVal = rows[from]?.close;
      if (baseVal === undefined) return true;
      const baseY = yAxis.convertToPixel(baseVal);

      ctx.save();
      // Dashed baseline reference
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = "rgba(138, 138, 144, 0.55)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(xAxis.convertToPixel(from), baseY);
      ctx.lineTo(xAxis.convertToPixel(to), baseY);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.lineWidth = 2;
      for (let i = from + 1; i <= to; i++) {
        const prevC = rows[i - 1]?.close;
        const curC = rows[i]?.close;
        if (prevC === undefined || curC === undefined) continue;
        const x1 = xAxis.convertToPixel(i - 1);
        const y1 = yAxis.convertToPixel(prevC);
        const x2 = xAxis.convertToPixel(i);
        const y2 = yAxis.convertToPixel(curC);
        const above = (prevC + curC) / 2 >= baseVal;
        ctx.strokeStyle = above ? "#22c55e" : "#ef4444";
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.fillStyle = above ? "rgba(34, 197, 94, 0.14)" : "rgba(239, 68, 68, 0.14)";
        ctx.beginPath();
        ctx.moveTo(x1, baseY);
        ctx.lineTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.lineTo(x2, baseY);
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
      return true;
    },
  });

  // Step-line chart renderer (rectilinear price steps)
  kc.registerIndicator({
    name: "MX_CHART_STEPLINE",
    shortName: "",
    series: "price",
    calcParams: [],
    figures: [],
    calc: (dataList) => dataList.map((d) => ({ close: d.close })),
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as Array<{ close?: number }>;
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      if (to <= from) return true;

      ctx.save();
      ctx.strokeStyle = "#7c3aed";
      ctx.lineWidth = 2;
      ctx.beginPath();
      let started = false;
      let prevY = 0;
      for (let i = from; i <= to; i++) {
        const curC = rows[i]?.close;
        if (curC === undefined) continue;
        const x = xAxis.convertToPixel(i);
        const y = yAxis.convertToPixel(curC);
        if (!started) {
          ctx.moveTo(x, y);
          started = true;
        } else {
          ctx.lineTo(x, prevY);
          ctx.lineTo(x, y);
        }
        prevY = y;
      }
      ctx.stroke();
      ctx.restore();
      return true;
    },
  });

  kc.registerIndicator({
    name: "MX_CANDLE_PATTERNS",
    shortName: "CANDLE",
    series: "price",
    calcParams: [],
    figures: [
      {
        key: "signal",
        title: "Pattern: ",
        type: "circle",
        styles: ({ data, indicator }) => {
          const cur = data.current as { bull?: boolean | null } | undefined;
          const custom = indicator.styles?.circles?.[0] as
            | { upColor?: string; downColor?: string }
            | undefined;
          if (cur?.bull === true) return { color: custom?.upColor || "#22c55e" };
          if (cur?.bull === false) return { color: custom?.downColor || "#ef4444" };
          return { color: custom?.upColor || "#f59e0b" };
        },
      },
    ],
    calc: (dataList) =>
      dataList.map((d, i) => {
        const body = Math.abs(d.close - d.open);
        const range = Math.max(1e-9, d.high - d.low);
        const upperShadow = d.high - Math.max(d.open, d.close);
        const lowerShadow = Math.min(d.open, d.close) - d.low;

        const prev = i > 0 ? dataList[i - 1] : null;
        const isBullEngulf =
          prev !== null &&
          d.close > d.open &&
          prev.close < prev.open &&
          d.close >= prev.open &&
          d.open <= prev.close;
        if (isBullEngulf) return { signal: d.low, tag: "BE", bull: true };

        const isBearEngulf =
          prev !== null &&
          d.close < d.open &&
          prev.close > prev.open &&
          d.open >= prev.close &&
          d.close <= prev.open;
        if (isBearEngulf) return { signal: d.high, tag: "SE", bull: false };

        const isHammer = lowerShadow > body * 2 && upperShadow <= Math.max(body * 0.6, range * 0.15) && body / range < 0.38;
        if (isHammer) return { signal: d.low, tag: "H", bull: true };

        const isShootingStar =
          upperShadow > body * 2 && lowerShadow <= Math.max(body * 0.6, range * 0.15) && body / range < 0.38;
        if (isShootingStar) return { signal: d.high, tag: "SS", bull: false };

        const isDoji = body / range < 0.1;
        if (isDoji) return { signal: d.high, tag: "D", bull: null };

        return {};
      }),
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const result = (indicator.result ?? []) as Array<{
        signal?: number;
        tag?: string;
        bull?: boolean | null;
      }>;
      ctx.font = "bold 9px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const from = Math.max(0, range.from);
      const to = Math.min(result.length - 1, range.to);
      for (let i = from; i <= to; i++) {
        const item = result[i];
        if (!item?.tag || item.signal === undefined) continue;
        const x = xAxis.convertToPixel(i);
        const yBase = yAxis.convertToPixel(item.signal);
        const y = item.bull === true ? yBase + 11 : yBase - 11;
        ctx.fillStyle =
          item.bull === true ? "#22c55e" : item.bull === false ? "#ef4444" : "#f59e0b";
        ctx.fillText(item.tag, x, y);
      }
      return false;
    },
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

  // Extended Chartavia 66+ Technical Studies Registry
  kc.registerIndicator({
    name: "MX_ALMA",
    shortName: "ALMA",
    series: "price",
    calcParams: [20],
    figures: [{ key: "alma", title: "ALMA: ", type: "line" }],
    calc: (dataList, indicator) => {
      const len = Math.max(3, Number(indicator.calcParams[0] ?? 20));
      const m = 0.85 * (len - 1);
      const s = len / 6;
      return dataList.map((_, i) => {
        if (i < len - 1) return {};
        let sum = 0;
        let wsum = 0;
        for (let j = 0; j < len; j++) {
          const w = Math.exp(-Math.pow(j - m, 2) / (2 * s * s));
          sum += dataList[i - (len - 1 - j)].close * w;
          wsum += w;
        }
        return { alma: wsum > 0 ? sum / wsum : dataList[i].close };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_VWMA",
    shortName: "VWMA",
    series: "price",
    calcParams: [20],
    figures: [{ key: "vwma", title: "VWMA: ", type: "line" }],
    calc: (dataList, indicator) => {
      const len = Math.max(2, Number(indicator.calcParams[0] ?? 20));
      return dataList.map((_, i) => {
        if (i < len - 1) return {};
        let pv = 0;
        let v = 0;
        for (let j = 0; j < len; j++) {
          const b = dataList[i - j];
          const vol = b.volume ?? 1;
          pv += b.close * vol;
          v += vol;
        }
        return { vwma: v > 0 ? pv / v : dataList[i].close };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_KAMA",
    shortName: "KAMA",
    series: "price",
    calcParams: [14],
    figures: [{ key: "kama", title: "KAMA: ", type: "line" }],
    calc: (dataList, indicator) => {
      const len = Math.max(3, Number(indicator.calcParams[0] ?? 14));
      let prev = dataList[0]?.close ?? 0;
      const fastSC = 2 / 3;
      const slowSC = 2 / 31;
      return dataList.map((b, i) => {
        if (i < len) {
          prev = b.close;
          return { kama: prev };
        }
        const dir = Math.abs(b.close - dataList[i - len].close);
        let vol = 0;
        for (let j = 0; j < len; j++) vol += Math.abs(dataList[i - j].close - dataList[i - j - 1].close);
        const er = vol > 0 ? dir / vol : 0;
        const sc = Math.pow(er * (fastSC - slowSC) + slowSC, 2);
        prev = prev + sc * (b.close - prev);
        return { kama: prev };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_MCGINLEY",
    shortName: "MD",
    series: "price",
    calcParams: [14],
    figures: [{ key: "md", title: "MD: ", type: "line" }],
    calc: (dataList, indicator) => {
      const n = Math.max(2, Number(indicator.calcParams[0] ?? 14));
      let md = dataList[0]?.close ?? 0;
      return dataList.map((b) => {
        const ratio = md > 0 ? b.close / md : 1;
        md = md + (b.close - md) / (n * Math.pow(Math.max(0.2, ratio), 4));
        return { md };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_VOL_STOP",
    shortName: "VSTOP",
    series: "price",
    calcParams: [20, 2],
    figures: [{ key: "stop", title: "Stop: ", type: "line" }],
    calc: (dataList, indicator) => {
      const len = Math.max(5, Number(indicator.calcParams[0] ?? 20));
      const mult = Math.max(0.5, Number(indicator.calcParams[1] ?? 2));
      return dataList.map((b, i) => {
        if (i < len) return {};
        let atr = 0;
        for (let j = 0; j < len; j++) {
          const cur = dataList[i - j];
          const prev = dataList[i - j - 1];
          atr += Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
        }
        atr /= len;
        const sma = dataList.slice(i - len + 1, i + 1).reduce((s, x) => s + x.close, 0) / len;
        return { stop: b.close >= sma ? b.close - atr * mult : b.close + atr * mult };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_AUTO_FIB",
    shortName: "AFIB",
    series: "price",
    calcParams: [60],
    figures: [
      { key: "f382", title: "38.2%: ", type: "line" },
      { key: "f500", title: "50%: ", type: "line" },
      { key: "f618", title: "61.8%: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const lb = Math.max(20, Number(indicator.calcParams[0] ?? 60));
      return dataList.map((_, i) => {
        const start = Math.max(0, i - lb + 1);
        const win = dataList.slice(start, i + 1);
        const hi = Math.max(...win.map((x) => x.high));
        const lo = Math.min(...win.map((x) => x.low));
        const sp = hi - lo;
        return { f382: hi - sp * 0.382, f500: hi - sp * 0.5, f618: hi - sp * 0.618 };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_TPO",
    shortName: "TPO",
    series: "price",
    calcParams: [40],
    figures: [
      { key: "vah", title: "VAH: ", type: "line" },
      { key: "poc", title: "POC: ", type: "line" },
      { key: "val", title: "VAL: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const lb = Math.max(10, Number(indicator.calcParams[0] ?? 40));
      return dataList.map((_, i) => {
        const win = dataList.slice(Math.max(0, i - lb + 1), i + 1);
        const sorted = win.map((x) => x.close).sort((a, b) => a - b);
        const val = sorted[Math.floor(sorted.length * 0.16)] ?? win[0].close;
        const poc = sorted[Math.floor(sorted.length * 0.5)] ?? win[0].close;
        const vah = sorted[Math.floor(sorted.length * 0.84)] ?? win[0].close;
        return { vah, poc, val };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_VORTEX",
    shortName: "VI",
    series: "normal",
    calcParams: [14],
    figures: [
      { key: "vip", title: "VI+: ", type: "line" },
      { key: "vin", title: "VI-: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const len = Math.max(2, Number(indicator.calcParams[0] ?? 14));
      return dataList.map((_, i) => {
        if (i < len) return {};
        let vp = 0, vn = 0, tr = 0;
        for (let j = 0; j < len; j++) {
          const cur = dataList[i - j], prev = dataList[i - j - 1];
          vp += Math.abs(cur.high - prev.low);
          vn += Math.abs(cur.low - prev.high);
          tr += Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
        }
        return tr > 0 ? { vip: vp / tr, vin: vn / tr } : {};
      });
    },
  });

  kc.registerIndicator({
    name: "MX_FISHER",
    shortName: "FT",
    series: "normal",
    calcParams: [9],
    figures: [
      { key: "ft", title: "Fisher: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const len = Math.max(3, Number(indicator.calcParams[0] ?? 9));
      let fish = 0;
      let val = 0;
      return dataList.map((_, i) => {
        const win = dataList.slice(Math.max(0, i - len + 1), i + 1);
        const hi = Math.max(...win.map((x) => x.high));
        const lo = Math.min(...win.map((x) => x.low));
        const hl = (dataList[i].high + dataList[i].low) / 2;
        const norm = hi > lo ? Math.max(-0.99, Math.min(0.99, 0.33 * 2 * ((hl - lo) / (hi - lo) - 0.5) + 0.67 * val)) : 0;
        val = norm;
        fish = 0.5 * Math.log((1 + val) / (1 - val)) + 0.5 * fish;
        return { ft: Number(fish.toFixed(3)) };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_SIMPLE_OSC",
    shortName: "OSC",
    series: "normal",
    calcParams: [14],
    figures: [{ key: "v", title: "Val: ", type: "line" }],
    calc: (dataList, indicator) => {
      const len = Math.max(2, Number(indicator.calcParams[0] ?? 14));
      return dataList.map((b, i) => {
        if (i < len) return {};
        const prev = dataList[i - len];
        const diff = b.close - prev.close;
        return { v: prev.close > 0 ? Number(((diff / prev.close) * 100).toFixed(2)) : 0 };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_CHOPPINESS",
    shortName: "CHOP",
    series: "normal",
    calcParams: [14],
    figures: [{ key: "chop", title: "CHOP: ", type: "line" }],
    calc: (dataList, indicator) => {
      const len = Math.max(3, Number(indicator.calcParams[0] ?? 14));
      return dataList.map((_, i) => {
        if (i < len) return {};
        let trSum = 0;
        let maxH = -Infinity, minL = Infinity;
        for (let j = 0; j < len; j++) {
          const cur = dataList[i - j], prev = dataList[i - j - 1];
          trSum += Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
          if (cur.high > maxH) maxH = cur.high;
          if (cur.low < minL) minL = cur.low;
        }
        const rng = maxH - minL;
        if (rng <= 0 || trSum <= 0) return { chop: 50 };
        return { chop: Number(((100 * Math.log10(trSum / rng)) / Math.log10(len)).toFixed(2)) };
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
        | {
            symbol?: string;
            color?: string;
            pointsByTime?: Record<number, number>;
            seriesPoints?: Array<{ ts: number; close: number }>;
          }
        | undefined;
      if (ext?.symbol) {
        indicator.shortName = ext.symbol;
      }
      const map = ext?.pointsByTime ?? {};
      const pts = ext?.seriesPoints;
      const MAX_GAP_MS = 7 * 86_400_000;
      let ptr = 0;
      let basePrice: number | null = null;
      return dataList.map((d) => {
        let p: number | undefined = map[d.timestamp];
        if (p === undefined && pts && pts.length > 0) {
          while (ptr + 1 < pts.length && pts[ptr + 1].ts <= d.timestamp) {
            ptr++;
          }
          const cand = pts[ptr];
          if (cand && Math.abs(d.timestamp - cand.ts) <= MAX_GAP_MS) {
            p = cand.close;
          } else if (pts[0] && d.timestamp < pts[0].ts && pts[0].ts - d.timestamp <= MAX_GAP_MS) {
            p = pts[0].close;
          }
        }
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
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number } } | undefined)?.line;
      const color =
        lineStyle?.color && lineStyle.color !== "#7c3aed"
          ? lineStyle.color
          : diff >= 0
          ? "#22c55e"
          : "#ef4444";
      const borderSize = lineStyle?.size || 1;
      const customLabel =
        typeof overlay.extendData === "string" && overlay.extendData.trim()
          ? overlay.extendData.trim()
          : "";
      const summary = `${diff >= 0 ? "+" : ""}${diff.toFixed(2)} (${pct.toFixed(2)}%)`;
      return [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: {
            style: "stroke_fill",
            color: `${color}22`,
            borderColor: color,
            borderSize,
          },
        },
        {
          type: "text",
          attrs: {
            x: x + 6,
            y: y + 6,
            text: customLabel ? `${customLabel} · ${summary}` : summary,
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
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number } } | undefined)?.line;
      const borderSize = lineStyle?.size || 1;
      const rewardPx = Math.abs(targetY - entryY);
      const riskPx = Math.max(1, Math.abs(stopY - entryY));
      const rr = (rewardPx / riskPx).toFixed(2);
      const customLabel =
        typeof overlay.extendData === "string" && overlay.extendData.trim()
          ? overlay.extendData.trim()
          : "";
      const tagText = `${isLong ? "LONG" : "SHORT"} ${rr}:1`;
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
            borderSize,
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
            borderSize,
          },
        },
        {
          type: "text",
          attrs: {
            x: x + 6,
            y: entryY - 6,
            text: customLabel ? `${customLabel} · ${tagText}` : tagText,
          },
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
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number } } | undefined)?.line;
      const color = lineStyle?.color || "#7c3aed";
      const borderSize = lineStyle?.size || 1;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const figures: any[] = [
        {
          type: "rect",
          attrs: {
            x,
            y,
            width: Math.max(2, Math.abs(p2.x - p1.x)),
            height: Math.max(2, Math.abs(p2.y - p1.y)),
          },
          styles: {
            style: "stroke_fill",
            color: `${color}24`,
            borderColor: color,
            borderSize,
          },
        },
      ];
      const customLabel =
        typeof overlay.extendData === "string" && overlay.extendData.trim()
          ? overlay.extendData.trim()
          : "";
      if (customLabel) {
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: x + 6, y: y + 6, text: customLabel },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            backgroundColor: color,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "elliottWave",
    totalStep: 6,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number } } | undefined)?.line;
      const color = lineStyle?.color || "#7c3aed";
      const size = lineStyle?.size || 2;
      const extObj = typeof overlay.extendData === "object" && overlay.extendData !== null ? (overlay.extendData as { label?: string; degree?: string }) : { label: String(overlay.extendData ?? "") };
      const customLabel = (extObj.label || "").trim();
      const degree = extObj.degree || "";
      const isMicro = degree.includes("Micro") || degree.includes("Minuette") || degree.includes("Subminuette") || degree.includes("Miniscule");
      const isSuper = degree.includes("Grand") || degree.includes("Super") || degree.includes("Millennium");
      const figures: any[] = [
        {
          type: "line",
          attrs: { coordinates },
          styles: { color, size },
        },
      ];
      coordinates.forEach((c, idx) => {
        const n = `${idx + 1}`;
        const tag = isSuper ? `[((${n}))]` : isMicro ? `${n}` : `(${n})`;
        figures.push({
          type: "text",
          attrs: { x: c.x - 4, y: c.y - 12, text: tag },
          styles: { style: "fill", color, size: isSuper ? 12 : 11, backgroundColor: "transparent" },
        });
      });
      if (customLabel && coordinates[0]) {
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: coordinates[0].x + 14, y: coordinates[0].y - 12, text: customLabel },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            backgroundColor: color,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "elliottABC",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const labels = ["(A)", "(B)", "(C)"];
      const figures: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size: 2 } }];
      coordinates.forEach((c, idx) => {
        figures.push({
          type: "text",
          attrs: { x: c.x - 6, y: c.y - 12, text: labels[idx] ?? `(${idx + 1})` },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      return figures;
    },
  });

  kc.registerOverlay({
    name: "elliottWXY",
    totalStep: 5,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#a855f7";
      const labels = ["(W)", "(X)", "(Y)", "(Z)"];
      const figures: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size: 2 } }];
      coordinates.forEach((c, idx) => {
        figures.push({
          type: "text",
          attrs: { x: c.x - 6, y: c.y - 12, text: labels[idx] ?? "" },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      return figures;
    },
  });

  kc.registerOverlay({
    name: "mxHarmonic",
    totalStep: 6,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#ec4899";
      const labels = ["X", "A", "B", "C", "D"];
      const figures: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size: 2 } }];
      if (coordinates.length >= 3) {
        figures.push({
          type: "polygon",
          attrs: { coordinates: [coordinates[0], coordinates[1], coordinates[2]] },
          styles: { style: "fill", color: `${color}22` },
        });
      }
      if (coordinates.length >= 5) {
        figures.push({
          type: "polygon",
          attrs: { coordinates: [coordinates[2], coordinates[3], coordinates[4]] },
          styles: { style: "fill", color: `${color}22` },
        });
      }
      coordinates.forEach((c, idx) => {
        figures.push({
          type: "text",
          attrs: { x: c.x - 4, y: c.y - 12, text: labels[idx] ?? "" },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      return figures;
    },
  });

  kc.registerOverlay({
    name: "mxCircle",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c1, c2] = coordinates;
      const r = Math.max(4, Math.hypot(c2.x - c1.x, c2.y - c1.y));
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      return [
        {
          type: "circle",
          attrs: { x: c1.x, y: c1.y, r },
          styles: { style: "stroke_fill", color: `${color}22`, borderColor: color, borderSize: 1.5 },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxTriangle",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#f59e0b";
      if (coordinates.length === 2) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size: 1.5 } }];
      }
      return [
        {
          type: "polygon",
          attrs: { coordinates },
          styles: { style: "stroke_fill", color: `${color}24`, borderColor: color, borderSize: 1.5 },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxCrossLine",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const p = coordinates[0];
      const color = (overlay.styles as any)?.line?.color || "#94a3b8";
      return [
        { type: "line", attrs: { coordinates: [{ x: 0, y: p.y }, { x: bounding.width, y: p.y }] }, styles: { color, size: 1, style: "dashed" } },
        { type: "line", attrs: { coordinates: [{ x: p.x, y: 0 }, { x: p.x, y: bounding.height }] }, styles: { color, size: 1, style: "dashed" } },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxPitchfork",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 3) return [{ type: "line", attrs: { coordinates }, styles: { color: "#3b82f6", size: 1.5 } }];
      const [p0, p1, p2] = coordinates;
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const dx = mid.x - p0.x || 1;
      const dy = mid.y - p0.y;
      const slope = dy / dx;
      const farX = bounding.width;
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const extPoint = (start: { x: number; y: number }) => ({ x: farX, y: start.y + slope * (farX - start.x) });
      return [
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size: 1 } },
        { type: "line", attrs: { coordinates: [p0, extPoint(p0)] }, styles: { color, size: 1.5 } },
        { type: "line", attrs: { coordinates: [p1, extPoint(p1)] }, styles: { color, size: 1, style: "dashed" } },
        { type: "line", attrs: { coordinates: [p2, extPoint(p2)] }, styles: { color, size: 1, style: "dashed" } },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxGannBox",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.abs(p2.x - p1.x);
      const h = Math.abs(p2.y - p1.y);
      const color = (overlay.styles as any)?.line?.color || "#06b6d4";
      const figs: any[] = [
        { type: "rect", attrs: { x, y, width: w, height: h }, styles: { style: "stroke_fill", color: `${color}14`, borderColor: color, borderSize: 1 } },
        { type: "line", attrs: { coordinates: [{ x, y }, { x: x + w, y: y + h }] }, styles: { color, size: 1, style: "dashed" } },
        { type: "line", attrs: { coordinates: [{ x, y: y + h }, { x: x + w, y }] }, styles: { color, size: 1, style: "dashed" } },
      ];
      for (const f of [0.25, 0.5, 0.75]) {
        figs.push({ type: "line", attrs: { coordinates: [{ x, y: y + h * f }, { x: x + w, y: y + h * f }] }, styles: { color: `${color}88`, size: 1 } });
        figs.push({ type: "line", attrs: { coordinates: [{ x: x + w * f, y }, { x: x + w * f, y: y + h }] }, styles: { color: `${color}88`, size: 1 } });
      }
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxFibExtension",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      if (coordinates.length < 3) return [{ type: "line", attrs: { coordinates }, styles: { color: "#f59e0b", size: 1.5, style: "dashed" } }];
      const [p0, p1, p2] = coordinates;
      const color = (overlay.styles as any)?.line?.color || "#f59e0b";
      const dy = p1.y - p0.y;
      const ratios = [0, 0.382, 0.618, 1.0, 1.272, 1.618, 2.618];
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [p0, p1, p2] }, styles: { color, size: 1, style: "dashed" } },
      ];
      ratios.forEach((r) => {
        const y = p2.y + dy * r;
        figs.push({ type: "line", attrs: { coordinates: [{ x: p2.x, y }, { x: bounding.width, y }] }, styles: { color, size: 1 } });
        figs.push({ type: "text", attrs: { x: p2.x + 6, y: y - 4, text: r.toFixed(3) }, styles: { style: "fill", color, size: 10, backgroundColor: "transparent" } });
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxFibTime",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const dx = p2.x - p1.x || 1;
      const color = (overlay.styles as any)?.line?.color || "#a855f7";
      const ratios = [0, 1, 1.618, 2.618, 4.236];
      const figs: any[] = [];
      ratios.forEach((r) => {
        const x = p1.x + dx * r;
        if (x >= 0 && x <= bounding.width) {
          figs.push({ type: "line", attrs: { coordinates: [{ x, y: 0 }, { x, y: bounding.height }] }, styles: { color, size: 1, style: "dashed" } });
          figs.push({ type: "text", attrs: { x: x + 4, y: 18, text: `${r}` }, styles: { style: "fill", color, size: 10, backgroundColor: "transparent" } });
        }
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxDateRange",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const w = Math.max(4, Math.abs(p2.x - p1.x));
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const t1 = overlay.points[0]?.timestamp ?? 0;
      const t2 = overlay.points[1]?.timestamp ?? 0;
      const hrs = Math.abs(t2 - t1) / 3600000;
      const label = hrs >= 24 ? `${(hrs / 24).toFixed(1)}d` : `${hrs.toFixed(1)}h`;
      return [
        { type: "rect", attrs: { x, y: 0, width: w, height: bounding.height }, styles: { style: "stroke_fill", color: `${color}18`, borderColor: color, borderSize: 1 } },
        { type: "text", attrs: { x: x + w / 2, y: 24, text: label, align: "center" }, styles: { style: "fill", color: "#fff", size: 11, backgroundColor: color, paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 } },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxBarsPattern",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.max(12, Math.abs(p2.x - p1.x));
      const h = Math.max(12, Math.abs(p2.y - p1.y));
      const v1 = overlay.points[0]?.value ?? 0;
      const v2 = overlay.points[1]?.value ?? 0;
      const pct = v1 > 0 ? ((v2 - v1) / v1) * 100 : 0;
      const color = pct >= 0 ? "#22c55e" : "#ef4444";
      return [
        { type: "rect", attrs: { x, y, width: w, height: h }, styles: { style: "stroke_fill", color: `${color}1f`, borderColor: color, borderSize: 1, styleLine: "dashed" } },
        { type: "line", attrs: { coordinates: [p1, { x: p1.x + w * 0.35, y: p1.y + (p2.y - p1.y) * 0.45 }, { x: p1.x + w * 0.65, y: p1.y + (p2.y - p1.y) * 0.2 }, p2] }, styles: { color, size: 2 } },
        { type: "text", attrs: { x: x + 6, y: y + 6, text: `Bars Pattern ${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%` }, styles: { style: "fill", color: "#fff", size: 10, backgroundColor: color, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 3 } },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxTextBadge",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1 || !overlay.extendData) return [];
      const lineStyle = (overlay.styles as { line?: { color?: string } } | undefined)?.line;
      const color = lineStyle?.color || "#7c3aed";
      const text = String(overlay.extendData).trim();
      if (!text) return [];
      return [
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: coordinates[0].x + 8, y: coordinates[0].y - 8, text },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            backgroundColor: color,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxScriptMarker",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const ext = (overlay.extendData ?? {}) as {
        symbol?: string;
        color?: string;
        position?: "above" | "below";
      };
      const color = ext.color || "#3b82f6";
      const isBelow = ext.position === "below";
      const text = ext.symbol || "▲";
      return [
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: coordinates[0].x,
            y: isBelow ? coordinates[0].y + 14 : coordinates[0].y - 14,
            text,
            align: "center",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color,
            size: 12,
            backgroundColor: "transparent",
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxOrderLine",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const y = coordinates[0].y;
      const ext = (overlay.extendData ?? {}) as {
        label?: string;
        color?: string;
        dashed?: boolean;
      };
      const color = ext.color || "#3b82f6";
      const label = ext.label || "";
      const figures: any[] = [
        {
          type: "line",
          attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: {
            style: ext.dashed === false ? "solid" : "dashed",
            color,
            size: 1.5,
            dashedValue: [5, 4],
          },
        },
      ];
      if (label) {
        figures.push({
          type: "text",
          attrs: {
            x: Math.max(8, bounding.width - 12),
            y: y - 10,
            text: label,
            align: "right",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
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
    sar: "MX_SAR",
    psar: "MX_SAR",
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
    "pivot-hl": "MX_PIVOT_HL",
    hma: "MX_HMA",
    "stoch-rsi": "MX_STOCHRSI",
    chandelier: "MX_CHANDELIER",
    "key-levels": "MX_KEY_LEVELS",
    candlestick: "MX_CANDLE_PATTERNS",
    "volume-profile": "MX_VOLUME_PROFILE",
    vrp: "MX_VOLUME_PROFILE",
    "session-vp": "MX_SESSION_VP",
    alma: "MX_ALMA",
    vwma: "MX_VWMA",
    kama: "MX_KAMA",
    mcginley: "MX_MCGINLEY",
    "vol-stop": "MX_VOL_STOP",
    zigzag: "MX_KEY_LEVELS",
    "auto-fib": "MX_AUTO_FIB",
    "chart-patterns": "MX_KEY_LEVELS",
    vortex: "MX_VORTEX",
    fisher: "MX_FISHER",
    stc: "MX_STOCHRSI",
    "connors-rsi": "MX_RSI",
    coppock: "MX_SIMPLE_OSC",
    dpo: "MX_SIMPLE_OSC",
    choppiness: "MX_CHOPPINESS",
    "force-index": "MX_DELTA",
    eom: "MX_SIMPLE_OSC",
    kvo: "MX_CMF",
    "elder-ray": "MX_SIMPLE_OSC",
    footprint: "MX_DELTA",
    "tpo-profile": "MX_TPO",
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
