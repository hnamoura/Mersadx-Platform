import type { KLineData, TooltipFeatureStyle } from "klinecharts";
import { detectCandlePatterns } from "@/lib/candle-patterns";
import { formatAIPricePlain, solvePixelYCollisions } from "@/lib/ai/format";
import {
  buildXAxisDateBadge,
  buildYAxisPriceBadge,
  computeFibLevelPrices,
  computePositionSizing,
  computeTrendlineStats,
  formatDrawingPrice,
  getContrastTextColor,
  isChartLogScale,
  isYAxisBadgeEnabled,
} from "@/lib/drawing-pro";
import type {
  LevelResult,
  PaintBarResult,
  SeriesResult,
  ScriptDrawingObject,
} from "@/lib/scripting/mersadscript/evaluator";
import {
  computeFootprintSeries,
  computePivotSeries,
  computeTpoSeries,
  type FootprintBarResult,
  type OhlcBarInput,
  type PivotPeriod,
  type PivotType,
  type TpoSessionRow,
} from "@/lib/quant-indicators";

let registered = false;

export function createIndicatorTooltipFeatures(opts: {
  canEdit?: boolean;
  textColor: string;
  accentColor: string;
  bgSurface2: string;
}): TooltipFeatureStyle[] {
  const base = {
    position: "middle" as const,
    marginLeft: 4,
    marginTop: 2,
    marginRight: 0,
    marginBottom: 0,
    paddingLeft: 2,
    paddingTop: 2,
    paddingRight: 2,
    paddingBottom: 2,
    size: 12,
    color: opts.textColor,
    activeColor: opts.accentColor,
    backgroundColor: "transparent",
    activeBackgroundColor: opts.bgSurface2,
    borderRadius: 4,
    type: "path" as const,
  };
  const features: TooltipFeatureStyle[] = [
    {
      ...base,
      id: "settings",
      content: {
        style: "stroke",
        lineWidth: 1.25,
        path: "M1 3 L11 3 M4 1.5 L4 4.5 M1 6 L11 6 M8 4.5 L8 7.5 M1 9 L11 9 M5 7.5 L5 10.5",
      },
    },
  ];
  if (opts.canEdit) {
    features.push({
      ...base,
      id: "edit",
      content: {
        style: "stroke",
        lineWidth: 1.25,
        path: "M4.5 2.5 L1.5 6 L4.5 9.5 M7.5 2.5 L10.5 6 L7.5 9.5",
      },
    });
  }
  features.push(
    {
      ...base,
      id: "toggle",
      content: {
        style: "stroke",
        lineWidth: 1.25,
        path: "M1 6 Q6 1.5 11 6 Q6 10.5 1 6 Z M5 6 Q6 4.8 7 6 Q6 7.2 5 6 Z",
      },
    },
    {
      ...base,
      id: "remove",
      activeColor: "#ef4444",
      content: {
        style: "stroke",
        lineWidth: 1.25,
        path: "M2.5 2.5 L9.5 9.5 M9.5 2.5 L2.5 9.5",
      },
    }
  );
  return features;
}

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

function calcRSIValues(values: number[], period: number): Array<number | undefined> {
  const n = Math.max(2, Math.round(period));
  const out: Array<number | undefined> = new Array(values.length).fill(undefined);
  let avgG = 0;
  let avgL = 0;
  for (let i = 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    if (i <= n) {
      avgG += gain / n;
      avgL += loss / n;
      if (i === n) {
        out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
      }
    } else {
      avgG = (avgG * (n - 1) + gain) / n;
      avgL = (avgL * (n - 1) + loss) / n;
      out[i] = avgL === 0 ? 100 : 100 - 100 / (1 + avgG / avgL);
    }
  }
  return out;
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

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if ([r, g, b].every(Number.isFinite)) return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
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

export interface VolumeProfileResult {
  bins: number[];
  buyBins: number[];
  sellBins: number[];
  lo: number;
  step: number;
  pocIdx: number;
  vahIdx: number;
  valIdx: number;
  poc: number;
  vah: number;
  val: number;
  maxBin: number;
}

export function computeVolumeProfileBins(
  bars: Array<{ high: number; low: number; close: number; volume?: number }>,
  binsCount: number
): VolumeProfileResult | null {
  if (bars.length === 0) return null;
  let hi = -Infinity;
  let lo = Infinity;
  for (const b of bars) {
    if (b.high > hi) hi = b.high;
    if (b.low < lo) lo = b.low;
  }
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) return null;
  if (hi <= lo) {
    const mid = bars[bars.length - 1].close;
    return {
      bins: [1],
      buyBins: [0.5],
      sellBins: [0.5],
      lo: mid,
      step: 1e-6,
      pocIdx: 0,
      vahIdx: 0,
      valIdx: 0,
      poc: mid,
      vah: mid,
      val: mid,
      maxBin: 1,
    };
  }
  const n = Math.max(6, Math.min(120, Math.round(binsCount)));
  const step = (hi - lo) / n;
  const bins = new Array<number>(n).fill(0);
  const buyBins = new Array<number>(n).fill(0);
  const sellBins = new Array<number>(n).fill(0);
  let totalVol = 0;

  for (const b of bars) {
    const vol = Math.max(1e-6, b.volume ?? 0);
    const buyRatio = Math.max(0, Math.min(1, (b.close - b.low) / Math.max(1e-9, b.high - b.low)));
    const lowIdx = Math.max(0, Math.min(n - 1, Math.floor((b.low - lo) / step)));
    const highIdx = Math.max(lowIdx, Math.min(n - 1, Math.floor((b.high - lo) / step)));
    const span = highIdx - lowIdx + 1;
    const perBin = vol / span;
    for (let k = lowIdx; k <= highIdx; k++) {
      bins[k] += perBin;
      buyBins[k] += perBin * buyRatio;
      sellBins[k] += perBin * (1 - buyRatio);
    }
    totalVol += vol;
  }

  let pocIdx = 0;
  for (let i = 1; i < n; i++) {
    if (bins[i] > bins[pocIdx]) pocIdx = i;
  }
  let vaVol = bins[pocIdx];
  let valIdx = pocIdx;
  let vahIdx = pocIdx;
  const target = totalVol * 0.7;
  while (vaVol < target && (valIdx > 0 || vahIdx < n - 1)) {
    const downVol = valIdx > 0 ? bins[valIdx - 1] : -1;
    const upVol = vahIdx < n - 1 ? bins[vahIdx + 1] : -1;
    if (upVol >= downVol && vahIdx < n - 1) {
      vahIdx++;
      vaVol += bins[vahIdx];
    } else if (valIdx > 0) {
      valIdx--;
      vaVol += bins[valIdx];
    } else {
      break;
    }
  }
  return {
    bins,
    buyBins,
    sellBins,
    lo,
    step,
    pocIdx,
    vahIdx,
    valIdx,
    poc: lo + (pocIdx + 0.5) * step,
    vah: lo + (vahIdx + 1) * step,
    val: lo + valIdx * step,
    maxBin: Math.max(...bins, 1e-9),
  };
}

export async function ensureCustomChartRegistrations(): Promise<void> {
  if (registered) return;
  const kc = await import("klinecharts");
  registered = true;

  // ── 1. Custom Indicators ─────────────────────────────────────────────────
  kc.registerIndicator({
    name: "MX_VOL_OVERLAY",
    shortName: "VOL",
    series: "volume",
    calcParams: [5, 10, 20],
    figures: [],
    createTooltipDataSource: ({ indicator, crosshair }) => {
      const rows = (indicator.result ?? []) as Array<{
        vol?: number;
        up?: boolean;
        ma1?: number;
        ma2?: number;
        ma3?: number;
      }>;
      const idx =
        typeof crosshair.dataIndex === "number" && crosshair.dataIndex >= 0
          ? crosshair.dataIndex
          : rows.length - 1;
      const r = rows[idx];
      const fmtVol = (n?: number) => {
        if (n === undefined || !Number.isFinite(n)) return "--";
        if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
        if (n >= 1_000) return `${(n / 1_000).toFixed(2)}K`;
        return n.toFixed(2);
      };
      if (!r) {
        return { name: "VOL", calcParamsText: "(5, 10, 20)", features: [], legends: [] };
      }
      return {
        name: "VOL",
        calcParamsText: "(5, 10, 20)",
        features: [],
        legends: [
          {
            title: { text: "Vol: ", color: "#94a3b8" },
            value: { text: fmtVol(r.vol), color: r.up ? "#22c55e" : "#ef4444" },
          },
          {
            title: { text: "MA5: ", color: "#f59e0b" },
            value: { text: fmtVol(r.ma1), color: "#f59e0b" },
          },
          {
            title: { text: "MA10: ", color: "#3b82f6" },
            value: { text: fmtVol(r.ma2), color: "#3b82f6" },
          },
          {
            title: { text: "MA20: ", color: "#a855f7" },
            value: { text: fmtVol(r.ma3), color: "#a855f7" },
          },
        ],
      };
    },
    calc: (dataList, indicator) => {
      const p1 = Math.max(1, Number(indicator.calcParams[0] ?? 5));
      const p2 = Math.max(1, Number(indicator.calcParams[1] ?? 10));
      const p3 = Math.max(1, Number(indicator.calcParams[2] ?? 20));
      const vols = dataList.map((d) => d.volume ?? 0);
      const ma1 = calcSMA(vols, p1);
      const ma2 = calcSMA(vols, p2);
      const ma3 = calcSMA(vols, p3);
      return dataList.map((d, i) => ({
        vol: d.volume ?? 0,
        up: d.close >= d.open,
        ma1: ma1[i],
        ma2: ma2[i],
        ma3: ma3[i],
      }));
    },
    draw: ({ ctx, chart, indicator, xAxis, bounding }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as Array<{
        vol?: number;
        up?: boolean;
        ma1?: number;
        ma2?: number;
        ma3?: number;
      }>;
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      if (to < from || bounding.height <= 40) return true;

      let maxVol = 0;
      for (let i = from; i <= to; i++) {
        const v = rows[i]?.vol ?? 0;
        if (v > maxVol) maxVol = v;
        maxVol = Math.max(maxVol, rows[i]?.ma1 ?? 0, rows[i]?.ma2 ?? 0, rows[i]?.ma3 ?? 0);
      }
      if (maxVol <= 0) return true;

      const bottomY = bounding.height;
      const zoneH = Math.max(24, bounding.height * 0.18);
      const x0 = xAxis.convertToPixel(from);
      const x1 = to > from ? xAxis.convertToPixel(from + 1) : x0 + 8;
      const barW = Math.max(1.5, Math.min(10, Math.abs(x1 - x0) * 0.62));

      ctx.save();
      for (let i = from; i <= to; i++) {
        const r = rows[i];
        if (!r || !r.vol) continue;
        const x = xAxis.convertToPixel(i);
        const h = (r.vol / maxVol) * zoneH;
        ctx.fillStyle = r.up ? "rgba(34, 197, 94, 0.30)" : "rgba(239, 68, 68, 0.30)";
        ctx.fillRect(x - barW / 2, bottomY - h, barW, h);
      }

      const drawMa = (key: "ma1" | "ma2" | "ma3", color: string) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        let started = false;
        for (let i = from; i <= to; i++) {
          const val = rows[i]?.[key];
          if (val === undefined || !Number.isFinite(val)) continue;
          const x = xAxis.convertToPixel(i);
          const y = bottomY - (val / maxVol) * zoneH;
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      };
      drawMa("ma1", "#f59e0b");
      drawMa("ma2", "#3b82f6");
      drawMa("ma3", "#a855f7");
      ctx.restore();
      return true;
    },
  });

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
      { key: "r3", title: "R3: ", type: "line" },
      { key: "s3", title: "S3: ", type: "line" },
      { key: "r4", title: "R4: ", type: "line" },
      { key: "s4", title: "S4: ", type: "line" },
      { key: "r5", title: "R5: ", type: "line" },
      { key: "s5", title: "S5: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as
        | { type?: string; period?: string; ny5pm?: boolean }
        | undefined;
      const mode = (ext?.type ?? "classic") as PivotType;
      const period = (ext?.period ?? "1D") as PivotPeriod;
      const ny5pm = Boolean(ext?.ny5pm);
      return computePivotSeries(dataList, mode, period, ny5pm);
    },
  });

  kc.registerIndicator({
    name: "MX_PIVOT_HL",
    shortName: "PVT HL",
    series: "price",
    calcParams: [5, 5],
    figures: [
      { key: "pivotHi", title: "PH: ", type: "circle" },
      { key: "pivotLo", title: "PL: ", type: "circle" },
    ],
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
      return true;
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
      const ext = (indicator.extendData ?? {}) as { upColor?: string; downColor?: string };
      const upColor = ext.upColor || "#22c55e";
      const downColor = ext.downColor || "#ef4444";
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
        ctx.strokeStyle = above ? upColor : downColor;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();

        ctx.fillStyle = hexToRgba(above ? upColor : downColor, 0.14);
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

      const ext = (indicator.extendData ?? {}) as { accentColor?: string; upColor?: string };
      ctx.save();
      ctx.strokeStyle = ext.accentColor || ext.upColor || "#7c3aed";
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

  // HLC Area renderer (shaded High-Low band + Close line)
  kc.registerIndicator({
    name: "MX_CHART_HLC_AREA",
    shortName: "",
    series: "price",
    calcParams: [],
    figures: [],
    calc: (dataList) => dataList.map((d) => ({ high: d.high, low: d.low, close: d.close })),
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as Array<{ high?: number; low?: number; close?: number }>;
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      if (to <= from) return true;
      const ext = (indicator.extendData ?? {}) as { accentColor?: string };
      const acc = ext.accentColor || "#7c3aed";
      ctx.save();
      ctx.fillStyle = hexToRgba(acc, 0.16);
      ctx.beginPath();
      for (let i = from; i <= to; i++) {
        const hi = rows[i]?.high;
        if (hi === undefined) continue;
        const x = xAxis.convertToPixel(i);
        const y = yAxis.convertToPixel(hi);
        if (i === from) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let i = to; i >= from; i--) {
        const lo = rows[i]?.low;
        if (lo === undefined) continue;
        ctx.lineTo(xAxis.convertToPixel(i), yAxis.convertToPixel(lo));
      }
      ctx.closePath();
      ctx.fill();

      ctx.strokeStyle = "rgba(124, 58, 237, 0.45)";
      ctx.lineWidth = 1;
      for (const key of ["high", "low"] as const) {
        ctx.beginPath();
        for (let i = from; i <= to; i++) {
          const val = rows[i]?.[key];
          if (val === undefined) continue;
          const x = xAxis.convertToPixel(i);
          const y = yAxis.convertToPixel(val);
          if (i === from) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      ctx.strokeStyle = "#a78bfa";
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = from; i <= to; i++) {
        const cl = rows[i]?.close;
        if (cl === undefined) continue;
        const x = xAxis.convertToPixel(i);
        const y = yAxis.convertToPixel(cl);
        if (i === from) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.restore();
      return true;
    },
  });

  // Columns renderer (vertical bar columns anchored at visible floor)
  kc.registerIndicator({
    name: "MX_CHART_COLUMNS",
    shortName: "",
    series: "price",
    calcParams: [],
    figures: [],
    calc: (dataList) => dataList.map((d) => ({ open: d.open, close: d.close, low: d.low })),
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as Array<{ open?: number; close?: number; low?: number }>;
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      if (to <= from) return true;
      let minLow = Infinity;
      for (let i = from; i <= to; i++) {
        const lo = rows[i]?.low;
        if (lo !== undefined && lo < minLow) minLow = lo;
      }
      const floorY = yAxis.convertToPixel(Number.isFinite(minLow) ? minLow : 0);
      const colW = Math.max(2, Math.min(12, Math.abs(xAxis.convertToPixel(Math.min(to, from + 1)) - xAxis.convertToPixel(from)) * 0.6));
      const ext = (indicator.extendData ?? {}) as { upColor?: string; downColor?: string };
      const upCol = ext.upColor || "#22c55e";
      const dnCol = ext.downColor || "#ef4444";
      ctx.save();
      for (let i = from; i <= to; i++) {
        const r = rows[i];
        if (!r || r.close === undefined) continue;
        const x = xAxis.convertToPixel(i);
        const topY = yAxis.convertToPixel(r.close);
        ctx.fillStyle = hexToRgba((r.close ?? 0) >= (r.open ?? r.close) ? upCol : dnCol, 0.72);
        ctx.fillRect(x - colW / 2, Math.min(topY, floorY), colW, Math.max(2, floorY - topY));
      }
      ctx.restore();
      return true;
    },
  });

  // Volume candles: body width scales with bar volume
  kc.registerIndicator({
    name: "MX_CHART_VOLCANDLES",
    shortName: "",
    series: "price",
    calcParams: [],
    figures: [],
    calc: (dataList) =>
      dataList.map((d) => ({ open: d.open, high: d.high, low: d.low, close: d.close, volume: d.volume ?? 0 })),
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as Array<{ open?: number; high?: number; low?: number; close?: number; volume?: number }>;
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      if (to < from) return true;
      let maxVol = 0;
      for (let i = from; i <= to; i++) maxVol = Math.max(maxVol, rows[i]?.volume ?? 0);
      const step = Math.abs(xAxis.convertToPixel(Math.min(to, from + 1)) - xAxis.convertToPixel(from)) || 8;
      const ext = (indicator.extendData ?? {}) as { upColor?: string; downColor?: string };
      const upCol = ext.upColor || "#22c55e";
      const dnCol = ext.downColor || "#ef4444";
      ctx.save();
      for (let i = from; i <= to; i++) {
        const r = rows[i];
        if (!r || r.open === undefined || r.close === undefined || r.high === undefined || r.low === undefined) continue;
        const x = xAxis.convertToPixel(i);
        const w = Math.max(1, Math.min(step * 0.95, step * 0.7 * (0.35 + 1.25 * Math.min(1, (r.volume ?? 0) / (maxVol || 1)))));
        const col = r.close >= r.open ? upCol : dnCol;
        const yO = yAxis.convertToPixel(r.open);
        const yC = yAxis.convertToPixel(r.close);
        ctx.strokeStyle = col;
        ctx.fillStyle = col;
        ctx.beginPath();
        ctx.moveTo(x, yAxis.convertToPixel(r.high));
        ctx.lineTo(x, yAxis.convertToPixel(r.low));
        ctx.stroke();
        ctx.fillRect(x - w / 2, Math.min(yO, yC), w, Math.max(1, Math.abs(yO - yC)));
      }
      ctx.restore();
      return true;
    },
  });

  // Histogram Price Equilibrium renderer
  kc.registerIndicator({
    name: "MX_CHART_HISTOGRAM",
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
      let sum = 0;
      let cnt = 0;
      for (let i = from; i <= to; i++) {
        if (rows[i]?.close !== undefined) {
          sum += rows[i].close!;
          cnt++;
        }
      }
      const midPrice = cnt > 0 ? sum / cnt : rows[from]?.close ?? 0;
      const midY = yAxis.convertToPixel(midPrice);
      const barW = Math.max(2, Math.min(10, Math.abs(xAxis.convertToPixel(Math.min(to, from + 1)) - xAxis.convertToPixel(from)) * 0.55));
      ctx.save();
      ctx.strokeStyle = "rgba(138, 138, 144, 0.5)";
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(xAxis.convertToPixel(from), midY);
      ctx.lineTo(xAxis.convertToPixel(to), midY);
      ctx.stroke();
      ctx.setLineDash([]);
      const ext = (indicator.extendData ?? {}) as { upColor?: string; downColor?: string };
      const upCol = ext.upColor || "#22c55e";
      const dnCol = ext.downColor || "#ef4444";
      for (let i = from; i <= to; i++) {
        const c = rows[i]?.close;
        if (c === undefined) continue;
        const x = xAxis.convertToPixel(i);
        const y = yAxis.convertToPixel(c);
        ctx.fillStyle = hexToRgba(c >= midPrice ? upCol : dnCol, 0.8);
        ctx.fillRect(x - barW / 2, Math.min(y, midY), barW, Math.max(2, Math.abs(y - midY)));
      }
      ctx.restore();
      return true;
    },
  });

  // Kagi Reversal Line renderer (thick Yang vs thin Yin)
  kc.registerIndicator({
    name: "MX_CHART_KAGI",
    shortName: "",
    series: "price",
    calcParams: [],
    figures: [],
    calc: (dataList) => {
      if (dataList.length === 0) return [];
      const revPct = 0.008;
      let dir: 1 | -1 = 1;
      let extreme = dataList[0].close;
      let shoulder = extreme;
      let waist = extreme;
      let yang = true;
      return dataList.map((d) => {
        const c = d.close;
        if (dir === 1) {
          if (c > extreme) {
            extreme = c;
            if (extreme > shoulder) yang = true;
          } else if (c <= extreme * (1 - revPct)) {
            shoulder = extreme;
            dir = -1;
            extreme = c;
            if (extreme < waist) yang = false;
          }
        } else {
          if (c < extreme) {
            extreme = c;
            if (extreme < waist) yang = false;
          } else if (c >= extreme * (1 + revPct)) {
            waist = extreme;
            dir = 1;
            extreme = c;
            if (extreme > shoulder) yang = true;
          }
        }
        return { close: extreme, yang };
      });
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as Array<{ close?: number; yang?: boolean }>;
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      if (to <= from) return true;
      const ext = (indicator.extendData ?? {}) as { upColor?: string; downColor?: string };
      const upCol = ext.upColor || "#22c55e";
      const dnCol = ext.downColor || "#ef4444";
      ctx.save();
      for (let i = from + 1; i <= to; i++) {
        const prev = rows[i - 1];
        const cur = rows[i];
        if (prev?.close === undefined || cur?.close === undefined) continue;
        const x1 = xAxis.convertToPixel(i - 1);
        const y1 = yAxis.convertToPixel(prev.close);
        const x2 = xAxis.convertToPixel(i);
        const y2 = yAxis.convertToPixel(cur.close);
        ctx.strokeStyle = cur.yang ? upCol : dnCol;
        ctx.lineWidth = cur.yang ? 3 : 1.4;
        ctx.beginPath();
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y1);
        ctx.lineTo(x2, y2);
        ctx.stroke();
      }
      ctx.restore();
      return true;
    },
  });

  kc.registerIndicator({
    name: "MX_CANDLE_PATTERNS",
    shortName: "CANDLE34",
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
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as { filter?: string; lang?: string } | undefined;
      const filter = ext?.filter ?? "all";
      const patterns = detectCandlePatterns(dataList);
      return dataList.map((d, i) => {
        const match = patterns[i];
        if (!match) return {};
        if (filter === "bullish" && match.bull !== true) return {};
        if (filter === "bearish" && match.bull !== false) return {};
        if (filter === "neutral" && match.bull !== null) return {};
        return {
          signal: match.bull === true ? d.low : d.high,
          tag: match.code,
          nameEn: match.nameEn,
          nameAr: match.nameAr,
          bull: match.bull,
        };
      });
    },
    createTooltipDataSource: ({ indicator, crosshair }) => {
      const rows = (indicator.result ?? []) as Array<{
        tag?: string;
        nameEn?: string;
        nameAr?: string;
        bull?: boolean | null;
      }>;
      const ext = indicator.extendData as { lang?: string } | undefined;
      const idx = crosshair.dataIndex ?? rows.length - 1;
      const item = rows[idx];
      if (!item?.tag) return { name: "CANDLE34", calcParamsText: "", legends: [], features: [] };
      const label =
        ext?.lang === "ar"
          ? `${item.tag} · ${item.nameAr ?? item.nameEn ?? ""}`
          : ext?.lang === "en"
            ? `${item.tag} · ${item.nameEn ?? ""}`
            : `${item.tag} · ${item.nameEn ?? ""} / ${item.nameAr ?? ""}`;
      const color =
        item.bull === true ? "#22c55e" : item.bull === false ? "#ef4444" : "#f59e0b";
      return {
        name: "CANDLE34",
        calcParamsText: "",
        legends: [{ title: "", value: { text: label, color } }],
        features: [],
      };
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const result = (indicator.result ?? []) as Array<{
        signal?: number;
        tag?: string;
        bull?: boolean | null;
      }>;
      ctx.save();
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
      ctx.restore();
      return false;
    },
  });

  kc.registerIndicator({
    name: "MX_VOLUME_PROFILE",
    shortName: "VP",
    series: "price",
    calcParams: [50, 24],
    figures: [
      { key: "vah", title: "VAH: ", type: "line" },
      { key: "poc", title: "POC: ", type: "line" },
      { key: "val", title: "VAL: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as { rows?: string | number } | undefined;
      const period = Math.max(5, Number(indicator.calcParams[0]) || 50);
      const binsCount = Math.max(6, Math.min(120, Number(ext?.rows ?? indicator.calcParams[1]) || 24));
      return dataList.map((_, i) => {
        if (i < period - 1) return {};
        const vp = computeVolumeProfileBins(dataList.slice(i - period + 1, i + 1), binsCount);
        if (!vp) return { poc: dataList[i].close, vah: dataList[i].close, val: dataList[i].close };
        return {
          poc: vp.poc,
          vah: vp.vah,
          val: vp.val,
          ...(i === dataList.length - 1 ? { vp } : {}),
        };
      });
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const rows = (indicator.result ?? []) as Array<{ vp?: VolumeProfileResult }>;
      const vp = rows[rows.length - 1]?.vp;
      if (!vp) return false;
      const range = chart.getVisibleRange();
      const rightX = xAxis.convertToPixel(Math.max(0, range.to));
      const leftX = xAxis.convertToPixel(Math.max(0, range.from));
      const barMaxW = Math.max(56, Math.abs(rightX - leftX) * 0.22);
      ctx.save();
      const yVah = yAxis.convertToPixel(vp.vah);
      const yVal = yAxis.convertToPixel(vp.val);
      ctx.fillStyle = "rgba(124, 58, 237, 0.08)";
      ctx.fillRect(rightX - barMaxW, Math.min(yVah, yVal), barMaxW, Math.abs(yVal - yVah));

      vp.bins.forEach((v, idx) => {
        const pBottom = vp.lo + idx * vp.step;
        const pTop = pBottom + vp.step;
        const yTop = yAxis.convertToPixel(pTop);
        const yBot = yAxis.convertToPixel(pBottom);
        const h = Math.max(2, Math.abs(yBot - yTop) - 1);
        const totalW = (v / vp.maxBin) * barMaxW;
        const buyW = v > 0 ? (vp.buyBins[idx] / v) * totalW : totalW * 0.5;
        const sellW = Math.max(0, totalW - buyW);
        const topY = Math.min(yTop, yBot);
        if (idx === vp.pocIdx) {
          ctx.fillStyle = "rgba(245, 158, 11, 0.85)";
          ctx.fillRect(rightX - totalW, topY, totalW, h);
        } else {
          ctx.fillStyle = idx >= vp.valIdx && idx <= vp.vahIdx ? "rgba(34, 197, 94, 0.45)" : "rgba(34, 197, 94, 0.22)";
          ctx.fillRect(rightX - buyW, topY, buyW, h);
          ctx.fillStyle = idx >= vp.valIdx && idx <= vp.vahIdx ? "rgba(239, 68, 68, 0.45)" : "rgba(239, 68, 68, 0.22)";
          ctx.fillRect(rightX - totalW, topY, sellW, h);
        }
      });

      const yPoc = yAxis.convertToPixel(vp.poc);
      ctx.font = "10px monospace";
      const labels: Array<[number, string, string]> = [
        [yVah, `VAH ${formatAIPricePlain(vp.vah)}`, "#38bdf8"],
        [yPoc, `POC ${formatAIPricePlain(vp.poc)}`, "#f59e0b"],
        [yVal, `VAL ${formatAIPricePlain(vp.val)}`, "#38bdf8"],
      ];
      for (const [py, txt, col] of labels) {
        ctx.strokeStyle = col;
        ctx.setLineDash([4, 3]);
        ctx.beginPath();
        ctx.moveTo(rightX - barMaxW, py);
        ctx.lineTo(rightX, py);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = col;
        ctx.fillText(txt, Math.max(8, rightX - barMaxW - 78), py + 3);
      }
      ctx.restore();
      return false;
    },
  });

  kc.registerIndicator({
    name: "MX_SESSION_VP",
    shortName: "SVP",
    series: "price",
    calcParams: [],
    figures: [{ key: "poc", title: "Session POC: ", type: "line" }],
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as { session?: string; rows?: string | number; nakedPoc?: boolean } | undefined;
      const session = ext?.session ?? "day";
      const rowsCount = Math.max(6, Math.min(72, Number(ext?.rows ?? 24) || 24));
      const showNaked = ext?.nakedPoc !== false;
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
      type SessionSegment = {
        startIdx: number;
        endIdx: number;
        vp: VolumeProfileResult;
        nakedEndIdx: number;
      };
      const segments: SessionSegment[] = [];
      let segStart = 0;
      let prevKey = dataList.length ? bucketKey(dataList[0].timestamp) : "";
      for (let i = 1; i <= dataList.length; i++) {
        const key = i < dataList.length ? bucketKey(dataList[i].timestamp) : "";
        if (i === dataList.length || key !== prevKey) {
          const vp = computeVolumeProfileBins(dataList.slice(segStart, i), rowsCount);
          if (vp) {
            let nakedEndIdx = i - 1;
            if (showNaked && i < dataList.length) {
              nakedEndIdx = dataList.length - 1;
              for (let j = i; j < dataList.length; j++) {
                if (dataList[j].low <= vp.poc && dataList[j].high >= vp.poc) {
                  nakedEndIdx = j;
                  break;
                }
              }
            }
            segments.push({ startIdx: segStart, endIdx: i - 1, vp, nakedEndIdx });
          }
          segStart = i;
          prevKey = key;
        }
      }
      const pocByBar = new Array<number>(dataList.length).fill(0);
      for (const seg of segments) {
        for (let i = seg.startIdx; i <= seg.endIdx; i++) pocByBar[i] = seg.vp.poc;
      }
      return dataList.map((_, i) => ({
        poc: pocByBar[i] || undefined,
        ...(i === dataList.length - 1 ? { segments } : {}),
      }));
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const rows = (indicator.result ?? []) as Array<{
        segments?: Array<{ startIdx: number; endIdx: number; vp: VolumeProfileResult; nakedEndIdx: number }>;
      }>;
      const segments = rows[rows.length - 1]?.segments;
      if (!segments?.length) return false;
      const range = chart.getVisibleRange();
      const visFrom = Math.max(0, Math.floor(range.from) - 10);
      const visTo = Math.ceil(range.to) + 10;
      ctx.save();
      for (let s = 0; s < segments.length; s++) {
        const seg = segments[s];
        const xStart = xAxis.convertToPixel(seg.startIdx);
        const xEnd = xAxis.convertToPixel(seg.endIdx);
        const xNaked = xAxis.convertToPixel(seg.nakedEndIdx);
        const vp = seg.vp;
        if (seg.endIdx >= visFrom && seg.startIdx <= visTo) {
          const spanW = Math.max(20, (xEnd - xStart) * 0.55);
          const yVah = yAxis.convertToPixel(vp.vah);
          const yVal = yAxis.convertToPixel(vp.val);
          ctx.fillStyle = "rgba(124, 58, 237, 0.06)";
          ctx.fillRect(xStart, Math.min(yVah, yVal), Math.max(12, xEnd - xStart), Math.abs(yVal - yVah));

          vp.bins.forEach((v, idx) => {
            const pBottom = vp.lo + idx * vp.step;
            const pTop = pBottom + vp.step;
            const yTop = yAxis.convertToPixel(pTop);
            const yBot = yAxis.convertToPixel(pBottom);
            const h = Math.max(1.5, Math.abs(yBot - yTop) - 0.5);
            const totalW = (v / vp.maxBin) * spanW;
            const buyW = v > 0 ? (vp.buyBins[idx] / v) * totalW : totalW * 0.5;
            const sellW = Math.max(0, totalW - buyW);
            const topY = Math.min(yTop, yBot);
            if (idx === vp.pocIdx) {
              ctx.fillStyle = "rgba(245, 158, 11, 0.85)";
              ctx.fillRect(xStart, topY, totalW, h);
            } else {
              ctx.fillStyle = "rgba(34, 197, 94, 0.35)";
              ctx.fillRect(xStart, topY, buyW, h);
              ctx.fillStyle = "rgba(239, 68, 68, 0.35)";
              ctx.fillRect(xStart + buyW, topY, sellW, h);
            }
          });
          ctx.strokeStyle = "rgba(56, 189, 248, 0.55)";
          ctx.setLineDash([3, 3]);
          ctx.beginPath();
          ctx.moveTo(xStart, yVah);
          ctx.lineTo(xEnd, yVah);
          ctx.moveTo(xStart, yVal);
          ctx.lineTo(xEnd, yVal);
          ctx.stroke();
        }
        if (seg.nakedEndIdx > seg.endIdx && seg.nakedEndIdx >= visFrom) {
          const yPoc = yAxis.convertToPixel(vp.poc);
          ctx.strokeStyle = "rgba(245, 158, 11, 0.78)";
          ctx.setLineDash([5, 4]);
          ctx.beginPath();
          ctx.moveTo(xEnd, yPoc);
          ctx.lineTo(xNaked, yPoc);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = "#f59e0b";
          ctx.font = "9px monospace";
          ctx.fillText(`nPOC ${formatAIPricePlain(vp.poc)}`, Math.max(xEnd + 4, xNaked - 86), yPoc - 3);
        }
      }
      ctx.restore();
      return false;
    },
  });

  // Dynamic Custom Script Indicator (reads extendData.series)
  type CustomScriptExtData = {
    series?: SeriesResult[];
    timestamps?: number[];
    paintBars?: PaintBarResult[];
    levels?: LevelResult[];
    drawings?: ScriptDrawingObject[];
    theme?: "dark" | "light";
    canEdit?: boolean;
  };

  function resolveSeriesSourceIdx(
    barTs: number,
    dataIdx: number,
    dataLen: number,
    valuesLen: number,
    tsMap: Map<number, number> | null
  ): number {
    const mapped = tsMap?.get(barTs);
    return mapped !== undefined ? mapped : dataIdx - (dataLen - valuesLen);
  }

  function applyDashPattern(
    ctx: CanvasRenderingContext2D,
    style: "solid" | "dashed" | "dotted" | undefined
  ) {
    if (style === "dashed") ctx.setLineDash([6, 4]);
    else if (style === "dotted") ctx.setLineDash([2, 3]);
    else ctx.setLineDash([]);
  }

  function extendLineToBounds(
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    left: number,
    right: number,
    extend: ScriptDrawingObject["extend"]
  ): [number, number, number, number] {
    if (extend === "none") return [x1, y1, x2, y2];
    const dx = x2 - x1;
    const dy = y2 - y1;
    if (Math.abs(dx) < 1e-6) return [x1, y1, x2, y2];
    const slope = dy / dx;
    let sx1 = x1;
    let sy1 = y1;
    let sx2 = x2;
    let sy2 = y2;
    const goRight = extend === "right" || extend === "both";
    const goLeft = extend === "left" || extend === "both";
    if (dx > 0) {
      if (goLeft) {
        sx1 = left;
        sy1 = y1 + (left - x1) * slope;
      }
      if (goRight) {
        sx2 = right;
        sy2 = y1 + (right - x1) * slope;
      }
    } else {
      if (goRight) {
        sx1 = right;
        sy1 = y1 + (right - x1) * slope;
      }
      if (goLeft) {
        sx2 = left;
        sy2 = y1 + (left - x1) * slope;
      }
    }
    return [sx1, sy1, sx2, sy2];
  }

  function fontPxForLabelSize(size?: string): number {
    switch (size) {
      case "tiny":
        return 9;
      case "small":
        return 10;
      case "large":
        return 13;
      case "huge":
        return 15;
      default:
        return 11;
    }
  }

  function drawRoundedRectPath(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ) {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }

  kc.registerIndicator({
    name: "MX_CUSTOM_SCRIPT",
    shortName: "SCRIPT",
    series: "normal",
    calcParams: [],
    figures: [{ key: "s0", title: "V0: ", type: "line" }],
    regenerateFigures: (_params: unknown[]) => [],
    createTooltipDataSource: ({ indicator, crosshair }) => {
      const ext = indicator.extendData as CustomScriptExtData | undefined;
      const isLight = ext?.theme === "light";
      const features = createIndicatorTooltipFeatures({
        canEdit: Boolean(ext?.canEdit),
        textColor: isLight ? "#6b7280" : "#9ca3af",
        accentColor: "#7c3aed",
        bgSurface2: isLight ? "#f3f4f6" : "#1f2433",
      });
      const rows = (indicator.result ?? []) as Array<Record<string, unknown>>;
      const idx =
        typeof crosshair.dataIndex === "number" && crosshair.dataIndex >= 0
          ? crosshair.dataIndex
          : rows.length - 1;
      const row = rows[idx] ?? {};
      const legends = (indicator.figures ?? [])
        .filter((fig) => typeof fig.title === "string" && fig.title.length > 0)
        .map((fig, fIdx) => {
          const s = ext?.series?.[fIdx];
          const color = s?.color || "#7c3aed";
          const rawVal = row[fig.key];
          const valText =
            typeof rawVal === "number" && Number.isFinite(rawVal)
              ? Math.abs(rawVal) >= 100
                ? rawVal.toFixed(2)
                : Math.abs(rawVal) >= 1
                  ? rawVal.toFixed(3)
                  : rawVal.toFixed(5)
              : "--";
          return {
            title: { text: fig.title!, color },
            value: { text: valText, color },
          };
        });
      return {
        name: indicator.shortName || "SCRIPT",
        calcParamsText: "",
        features,
        legends,
      };
    },
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as CustomScriptExtData | undefined;
      const seriesList = ext?.series ?? [];
      const tsList = ext?.timestamps;
      if (seriesList.length > 0) {
        indicator.figures = seriesList.map((s, idx) => ({
          key: `s${idx}`,
          title: `${s.name}: `,
          type: s.drawStyle === "columns" || s.style === "histogram" ? "bar" : "line",
          baseValue: s.drawStyle === "columns" || s.style === "histogram" ? 0 : undefined,
          styles: () => ({
            style: s.style === "dashed" ? "dashed" : "solid",
            dashedValue: [6, 4],
            color: s.color || "#7c3aed",
            size: s.width || 2,
          }),
        }));
      } else {
        indicator.figures = [];
      }
      const timeIndexMap =
        Array.isArray(tsList) && tsList.length > 0
          ? new Map<number, number>(tsList.map((t, i) => [t, i]))
          : null;
      return dataList.map((d, idx) => {
        const row: Record<string, number | undefined> = {};
        seriesList.forEach((s, sIdx) => {
          const srcIdx = resolveSeriesSourceIdx(
            d.timestamp,
            idx,
            dataList.length,
            s.values.length,
            timeIndexMap
          );
          const v = srcIdx >= 0 && srcIdx < s.values.length ? s.values[srcIdx] : undefined;
          if (v !== null && v !== undefined && Number.isFinite(v)) {
            row[`s${sIdx}`] = v;
          }
        });
        return row;
      });
    },
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const ext = indicator.extendData as CustomScriptExtData | undefined;
      const dataList = chart.getDataList();
      if (!dataList.length) return false;
      const range = chart.getVisibleRange();
      const from = Math.max(0, Math.floor(range.from));
      const to = Math.min(dataList.length - 1, Math.ceil(range.to));
      const barStep =
        to > from
          ? Math.max(2, Math.abs(xAxis.convertToPixel(from + 1) - xAxis.convertToPixel(from)))
          : 8;

      const extTs = ext?.timestamps;
      const tsIndexMap =
        Array.isArray(extTs) && extTs.length > 0
          ? new Map<number, number>(extTs.map((t, i) => [t, i]))
          : null;
      const dataTsMap = new Map<number, number>(dataList.map((d, i) => [d.timestamp, i]));
      const stepMs =
        dataList.length >= 2
          ? Math.max(1000, dataList[dataList.length - 1].timestamp - dataList[dataList.length - 2].timestamp)
          : 60_000;

      const resolveBarX = (barTime: number, barIdxHint?: number): number => {
        const exactIdx = dataTsMap.get(barTime);
        if (exactIdx !== undefined) return xAxis.convertToPixel(exactIdx);
        if (typeof barIdxHint === "number" && Number.isFinite(barIdxHint) && extTs?.length) {
          const dataIdx = barIdxHint + (dataList.length - extTs.length);
          if (dataIdx >= 0 && dataIdx < dataList.length) {
            return xAxis.convertToPixel(dataIdx);
          }
          if (dataIdx >= dataList.length) {
            return xAxis.convertToPixel(dataList.length - 1) + (dataIdx - (dataList.length - 1)) * barStep;
          }
          return xAxis.convertToPixel(0) + dataIdx * barStep;
        }
        return (
          xAxis.convertToPixel(dataList.length - 1) +
          ((barTime - dataList[dataList.length - 1].timestamp) / stepMs) * barStep
        );
      };

      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      // 1. Paint bars highlight (only on main price pane + candle/OHLC modes)
      const isPricePane = (indicator as any).paneId === "candle_pane" || !indicator.paneId || indicator.paneId === "candle_pane";
      const candleStyleType = String((chart.getStyles?.() as any)?.candle?.type ?? "candle_solid");
      const canPaintCandleBars =
        isPricePane && candleStyleType !== "area" && candleStyleType !== "line";
      if (canPaintCandleBars && ext?.paintBars?.length) {
        const paintByTs = new Map<number, string>(ext.paintBars.map((p) => [p.time, p.color]));
        const w = Math.max(2, Math.min(18, barStep * 0.72));
        for (let i = from; i <= to; i++) {
          const bar = dataList[i];
          const col = paintByTs.get(bar.timestamp);
          if (!col) continue;
          const x = xAxis.convertToPixel(i);
          const yHi = yAxis.convertToPixel(bar.high);
          const yLo = yAxis.convertToPixel(bar.low);
          const yOp = yAxis.convertToPixel(bar.open);
          const yCl = yAxis.convertToPixel(bar.close);
          ctx.strokeStyle = col;
          ctx.lineWidth = Math.max(1, Math.min(2.2, barStep * 0.14));
          ctx.globalAlpha = 0.92;
          ctx.beginPath();
          ctx.moveTo(x, yHi);
          ctx.lineTo(x, yLo);
          ctx.stroke();
          ctx.fillStyle = col;
          ctx.globalAlpha = 0.88;
          ctx.fillRect(x - w / 2, Math.min(yOp, yCl), w, Math.max(2, Math.abs(yCl - yOp)));
        }
        ctx.globalAlpha = 1;
      }

      // 2. Horizontal levels with labels
      if (ext?.levels?.length) {
        ctx.font = "10px monospace";
        ctx.textBaseline = "bottom";
        ctx.textAlign = "right";
        for (const lv of ext.levels) {
          if (!Number.isFinite(lv.value)) continue;
          const y = yAxis.convertToPixel(lv.value);
          if (y < bounding.top - 12 || y > bounding.top + bounding.height + 12) continue;
          ctx.save();
          ctx.strokeStyle = lv.color || "#64748b";
          ctx.lineWidth = 1;
          ctx.globalAlpha = 0.85;
          ctx.setLineDash(lv.dashed ? [5, 4] : []);
          ctx.beginPath();
          ctx.moveTo(bounding.left, y);
          ctx.lineTo(bounding.left + bounding.width, y);
          ctx.stroke();
          if (lv.name) {
            ctx.setLineDash([]);
            ctx.fillStyle = lv.color || "#94a3b8";
            ctx.fillText(lv.name, bounding.left + bounding.width - 6, y - 3);
          }
          ctx.restore();
        }
      }

      // 3. Draw all script series (line, columns, dots, area, steps, per-bar colors)
      for (const s of ext?.series ?? []) {
        const drawStyle = s.drawStyle ?? (s.style === "histogram" ? "columns" : "line");
        const baseColor = s.color || "#7c3aed";
        const lineW = Math.max(1, s.width || 2);
        const pts: Array<{ x: number; y: number; val: number; color: string }> = [];

        for (let i = from; i <= to; i++) {
          const bar = dataList[i];
          const srcIdx = resolveSeriesSourceIdx(
            bar.timestamp,
            i,
            dataList.length,
            s.values.length,
            tsIndexMap
          );
          const v = srcIdx >= 0 && srcIdx < s.values.length ? s.values[srcIdx] : null;
          if (v === null || v === undefined || !Number.isFinite(v)) {
            if (pts.length > 0 && (drawStyle === "line" || drawStyle === "steps" || drawStyle === "area")) {
              pts.push({ x: Number.NaN, y: Number.NaN, val: Number.NaN, color: baseColor });
            }
            continue;
          }
          const ptColor = (srcIdx >= 0 ? s.colors?.[srcIdx] : null) || baseColor;
          pts.push({
            x: xAxis.convertToPixel(i),
            y: yAxis.convertToPixel(v),
            val: v,
            color: ptColor,
          });
        }

        if (drawStyle === "columns") {
          const zeroY = Math.max(
            bounding.top,
            Math.min(bounding.top + bounding.height, yAxis.convertToPixel(0))
          );
          const colW = Math.max(2, Math.min(18, barStep * 0.68));
          for (const p of pts) {
            if (!Number.isFinite(p.x)) continue;
            ctx.fillStyle = p.color;
            ctx.globalAlpha = 0.85;
            const topY = Math.min(p.y, zeroY);
            const barH = Math.max(1, Math.abs(zeroY - p.y));
            ctx.fillRect(p.x - colW / 2, topY, colW, barH);
          }
          ctx.globalAlpha = 1;
          continue;
        }

        if (drawStyle === "dots") {
          const radius = Math.max(2, lineW + 0.5);
          for (const p of pts) {
            if (!Number.isFinite(p.x)) continue;
            ctx.fillStyle = p.color;
            ctx.beginPath();
            ctx.arc(p.x, p.y, radius, 0, Math.PI * 2);
            ctx.fill();
          }
          continue;
        }

        const isSteps = drawStyle === "steps";
        if (drawStyle === "area") {
          const baseY = Math.max(
            bounding.top,
            Math.min(bounding.top + bounding.height, yAxis.convertToPixel(0))
          );
          let seg: typeof pts = [];
          const flushAreaSeg = () => {
            if (seg.length < 2) {
              seg = [];
              return;
            }
            ctx.save();
            ctx.beginPath();
            ctx.moveTo(seg[0].x, baseY);
            for (const p of seg) ctx.lineTo(p.x, p.y);
            ctx.lineTo(seg[seg.length - 1].x, baseY);
            ctx.closePath();
            ctx.fillStyle = baseColor;
            ctx.globalAlpha = 0.16;
            ctx.fill();
            ctx.restore();
            seg = [];
          };
          for (const p of pts) {
            if (!Number.isFinite(p.x)) flushAreaSeg();
            else seg.push(p);
          }
          flushAreaSeg();
        }

        // Stroke line / area outline / steps
        ctx.save();
        ctx.lineWidth = lineW;
        ctx.lineJoin = "round";
        ctx.lineCap = "round";
        applyDashPattern(ctx, s.style === "dashed" ? "dashed" : "solid");
        const hasPerBarColors = Boolean(s.colors?.some((c) => Boolean(c)));
        if (hasPerBarColors) {
          for (let j = 1; j < pts.length; j++) {
            const a = pts[j - 1];
            const b = pts[j];
            if (!Number.isFinite(a.x) || !Number.isFinite(b.x)) continue;
            ctx.strokeStyle = b.color;
            ctx.beginPath();
            ctx.moveTo(a.x, a.y);
            if (isSteps) ctx.lineTo(b.x, a.y);
            ctx.lineTo(b.x, b.y);
            ctx.stroke();
          }
        } else {
          ctx.strokeStyle = baseColor;
          ctx.beginPath();
          let drawing = false;
          let prevPt: (typeof pts)[number] | null = null;
          for (const p of pts) {
            if (!Number.isFinite(p.x)) {
              drawing = false;
              prevPt = null;
              continue;
            }
            if (!drawing) {
              ctx.moveTo(p.x, p.y);
              drawing = true;
            } else {
              if (isSteps && prevPt) ctx.lineTo(p.x, prevPt.y);
              ctx.lineTo(p.x, p.y);
            }
            prevPt = p;
          }
          ctx.stroke();
        }
        ctx.restore();
      }

      // 4. MersadScript 0.5 Drawing Objects (line, box, label, vline, hline, circle)
      const rightEdge = bounding.left + bounding.width;
      const bottomEdge = bounding.top + bounding.height;
      for (const obj of ext?.drawings ?? []) {
        ctx.save();
        ctx.strokeStyle = obj.color || "#3b82f6";
        ctx.lineWidth = Math.max(1, obj.width || 1);
        applyDashPattern(ctx, obj.style);

        if (obj.type === "line") {
          const x1 = resolveBarX(obj.t1, obj.x1);
          const y1 = yAxis.convertToPixel(obj.y1);
          const x2 = resolveBarX(obj.t2, obj.x2);
          const y2 = yAxis.convertToPixel(obj.y2);
          const [lx1, ly1, lx2, ly2] = extendLineToBounds(
            x1,
            y1,
            x2,
            y2,
            bounding.left,
            rightEdge,
            obj.extend
          );
          ctx.beginPath();
          ctx.moveTo(lx1, ly1);
          ctx.lineTo(lx2, ly2);
          ctx.stroke();
        } else if (obj.type === "box") {
          const px1 = resolveBarX(obj.t1, obj.x1);
          const py1 = yAxis.convertToPixel(obj.y1);
          const px2 = resolveBarX(obj.t2, obj.x2);
          const py2 = yAxis.convertToPixel(obj.y2);
          const bx = Math.min(px1, px2);
          const by = Math.min(py1, py2);
          const bw = Math.max(2, Math.abs(px2 - px1));
          const bh = Math.max(2, Math.abs(py2 - py1));
          if (obj.fill) {
            ctx.fillStyle = obj.fill;
            ctx.fillRect(bx, by, bw, bh);
          }
          ctx.strokeRect(bx, by, bw, bh);
          if (obj.text) {
            ctx.font = "11px sans-serif";
            ctx.fillStyle = obj.textColor || obj.color || "#e5e7eb";
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(obj.text, bx + bw / 2, by + bh / 2, Math.max(16, bw - 6));
          }
        } else if (obj.type === "vline") {
          const vx = resolveBarX(obj.t1, obj.x1);
          ctx.beginPath();
          ctx.moveTo(vx, bounding.top);
          ctx.lineTo(vx, bottomEdge);
          ctx.stroke();
          if (obj.text) {
            ctx.font = "10px monospace";
            ctx.fillStyle = obj.color || "#e5e7eb";
            ctx.textAlign = "left";
            ctx.textBaseline = "top";
            ctx.fillText(obj.text, vx + 4, bounding.top + 4);
          }
        } else if (obj.type === "hline") {
          const hy = yAxis.convertToPixel(obj.y1);
          if (hy >= bounding.top - 12 && hy <= bottomEdge + 12) {
            const startX = obj.extend === "right" ? Math.max(bounding.left, resolveBarX(obj.t1, obj.x1)) : bounding.left;
            ctx.beginPath();
            ctx.moveTo(startX, hy);
            ctx.lineTo(rightEdge, hy);
            ctx.stroke();
            if (obj.text) {
              ctx.font = "10px monospace";
              ctx.fillStyle = obj.color || "#e5e7eb";
              ctx.textAlign = "right";
              ctx.textBaseline = "bottom";
              ctx.fillText(obj.text, rightEdge - 6, hy - 3);
            }
          }
        } else if (obj.type === "circle") {
          const cx = resolveBarX(obj.t1, obj.x1);
          const cy = yAxis.convertToPixel(obj.y1);
          const edgeX = resolveBarX(obj.t2, obj.x2);
          const edgeY = yAxis.convertToPixel(obj.y2);
          const radius = Math.max(3, Math.hypot(edgeX - cx, edgeY - cy));
          ctx.beginPath();
          ctx.arc(cx, cy, radius, 0, Math.PI * 2);
          if (obj.fill) {
            ctx.fillStyle = obj.fill;
            ctx.fill();
          }
          ctx.stroke();
        } else if (obj.type === "label" && obj.text) {
          const lx = resolveBarX(obj.t1, obj.x1);
          const ly = yAxis.convertToPixel(obj.y1);
          const fPx = fontPxForLabelSize(obj.size);
          ctx.font = `600 ${fPx}px sans-serif`;
          const tw = ctx.measureText(obj.text).width;
          const padX = 6;
          const padY = 3;
          const boxW = tw + padX * 2;
          const boxH = fPx + padY * 2;
          const offsetY = obj.where === "above" ? -boxH / 2 - 8 : obj.where === "below" ? boxH / 2 + 8 : 0;
          const cy = ly + offsetY;
          const transparentBg = !obj.color || obj.color === "#00000000";
          if (!transparentBg) {
            drawRoundedRectPath(ctx, lx - boxW / 2, cy - boxH / 2, boxW, boxH, 4);
            ctx.fillStyle = obj.color;
            ctx.fill();
          }
          ctx.fillStyle =
            obj.textColor ||
            (transparentBg ? (ext?.theme === "light" ? "#17161a" : "#e5e7eb") : "#ffffff");
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(obj.text, lx, cy);
        }
        ctx.restore();
      }

      ctx.restore();
      return true;
    },
  });

  // Extended MersadX 66+ Technical Studies Registry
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
      let isUptrend = true;
      let maxClose = 0;
      let minClose = Infinity;
      let stop = 0;
      return dataList.map((b, i) => {
        if (i < len) {
          maxClose = Math.max(maxClose, b.close);
          minClose = Math.min(minClose, b.close);
          return {};
        }
        let atr = 0;
        for (let j = 0; j < len; j++) {
          const cur = dataList[i - j];
          const prev = dataList[i - j - 1];
          atr += Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
        }
        atr /= len;
        if (i === len) {
          maxClose = b.close;
          minClose = b.close;
          isUptrend = b.close >= dataList[0].close;
          stop = isUptrend ? maxClose - atr * mult : minClose + atr * mult;
          return { stop };
        }
        if (isUptrend) {
          maxClose = Math.max(maxClose, b.close);
          stop = Math.max(stop, maxClose - atr * mult);
          if (b.close < stop) {
            isUptrend = false;
            minClose = b.close;
            stop = minClose + atr * mult;
          }
        } else {
          minClose = Math.min(minClose, b.close);
          stop = Math.min(stop, minClose + atr * mult);
          if (b.close > stop) {
            isUptrend = true;
            maxClose = b.close;
            stop = maxClose - atr * mult;
          }
        }
        return { stop };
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
    calcParams: [24],
    figures: [
      { key: "vah", title: "VAH: ", type: "line" },
      { key: "poc", title: "POC: ", type: "line" },
      { key: "val", title: "VAL: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const bins = Math.max(8, Math.min(48, Number(indicator.calcParams[0] ?? 24)));
      return computeTpoSeries(dataList, bins);
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as TpoSessionRow[];
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      const barStep = to > from ? Math.abs(xAxis.convertToPixel(from + 1) - xAxis.convertToPixel(from)) : 8;
      if (barStep < 3) return false;

      ctx.save();
      ctx.font = "bold 8px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      for (let i = from; i <= to; i++) {
        const r = rows[i];
        if (!r?.isSessionStart || !r.lettersByBin) continue;
        const startX = xAxis.convertToPixel(i);
        const yVah = yAxis.convertToPixel(r.vah);
        const yVal = yAxis.convertToPixel(r.val);
        ctx.fillStyle = "rgba(59, 130, 246, 0.08)";
        ctx.fillRect(startX, Math.min(yVah, yVal), Math.max(24, barStep * 6), Math.abs(yVal - yVah));
        if (barStep >= 5) {
          for (const bin of r.lettersByBin) {
            if (!bin.letters) continue;
            const py = yAxis.convertToPixel(bin.priceMid);
            ctx.fillStyle =
              Math.abs(bin.priceMid - r.poc) < 1e-6
                ? "#f59e0b"
                : "rgba(148, 163, 184, 0.72)";
            ctx.fillText(bin.letters.slice(0, 12), startX + 2, py);
          }
        }
      }
      ctx.restore();
      return false;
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

  // 11 Dedicated Indicators (Replacing Fallbacks)
  kc.registerIndicator({
    name: "MX_ZIGZAG",
    shortName: "ZZ",
    series: "price",
    calcParams: [5],
    figures: [{ key: "zz", title: "ZigZag: ", type: "line" }],
    calc: (dataList, indicator) => {
      const devPct = Math.max(0.5, Number(indicator.calcParams[0] ?? 5)) / 100;
      const depth = Math.max(1, Math.round(Number(indicator.calcParams[1] ?? 3)));
      if (dataList.length === 0) return [];
      const pivots: Array<{ idx: number; price: number }> = [{ idx: 0, price: dataList[0].close }];
      let dir: 1 | -1 = 1;
      let extIdx = 0;
      let extPrice = dataList[0].high;
      for (let i = 1; i < dataList.length; i++) {
        const b = dataList[i];
        if (dir === 1) {
          if (b.high >= extPrice) {
            extPrice = b.high;
            extIdx = i;
          } else if (i - extIdx >= depth && b.low <= extPrice * (1 - devPct)) {
            pivots.push({ idx: extIdx, price: extPrice });
            dir = -1;
            extIdx = i;
            extPrice = b.low;
          }
        } else {
          if (b.low <= extPrice) {
            extPrice = b.low;
            extIdx = i;
          } else if (i - extIdx >= depth && b.high >= extPrice * (1 + devPct)) {
            pivots.push({ idx: extIdx, price: extPrice });
            dir = 1;
            extIdx = i;
            extPrice = b.high;
          }
        }
      }
      pivots.push({ idx: extIdx, price: extPrice });
      const out: Array<{ zz?: number }> = dataList.map(() => ({}));
      for (let p = 0; p < pivots.length - 1; p++) {
        const a = pivots[p];
        const b = pivots[p + 1];
        const span = Math.max(1, b.idx - a.idx);
        for (let i = a.idx; i <= b.idx; i++) {
          const t = (i - a.idx) / span;
          out[i] = { zz: a.price + (b.price - a.price) * t };
        }
      }
      return out;
    },
  });

  kc.registerIndicator({
    name: "MX_CHART_PATTERNS",
    shortName: "PAT",
    series: "price",
    calcParams: [40],
    figures: [{ key: "neck", title: "Neckline: ", type: "line" }],
    calc: (dataList, indicator) => {
      const lb = Math.max(15, Number(indicator.calcParams[0] ?? 40));
      const out: Array<{ neck?: number; tag?: string; price?: number; bull?: boolean }> = dataList.map(() => ({}));
      const highs: Array<{ idx: number; val: number }> = [];
      const lows: Array<{ idx: number; val: number }> = [];
      for (let i = 3; i < dataList.length - 3; i++) {
        const d = dataList[i];
        if (d.high >= dataList[i - 1].high && d.high >= dataList[i - 2].high && d.high > dataList[i + 1].high && d.high > dataList[i + 2].high) {
          highs.push({ idx: i, val: d.high });
        }
        if (d.low <= dataList[i - 1].low && d.low <= dataList[i - 2].low && d.low < dataList[i + 1].low && d.low < dataList[i + 2].low) {
          lows.push({ idx: i, val: d.low });
        }
      }
      for (let h = 1; h < highs.length; h++) {
        const prev = highs[h - 1];
        const cur = highs[h];
        if (cur.idx - prev.idx <= lb && Math.abs(cur.val - prev.val) / Math.max(1e-9, prev.val) < 0.015) {
          const slice = dataList.slice(prev.idx, cur.idx + 1);
          const neck = Math.min(...slice.map((x) => x.low));
          for (let j = prev.idx; j <= Math.min(dataList.length - 1, cur.idx + 8); j++) {
            out[j] = { ...out[j], neck };
          }
          out[cur.idx] = { ...out[cur.idx], neck, tag: "DT", price: cur.val, bull: false };
        }
      }
      for (let l = 1; l < lows.length; l++) {
        const prev = lows[l - 1];
        const cur = lows[l];
        if (cur.idx - prev.idx <= lb && Math.abs(cur.val - prev.val) / Math.max(1e-9, prev.val) < 0.015) {
          const slice = dataList.slice(prev.idx, cur.idx + 1);
          const neck = Math.max(...slice.map((x) => x.high));
          for (let j = prev.idx; j <= Math.min(dataList.length - 1, cur.idx + 8); j++) {
            out[j] = { ...out[j], neck };
          }
          out[cur.idx] = { ...out[cur.idx], neck, tag: "DB", price: cur.val, bull: true };
        }
      }
      return out;
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const result = (indicator.result ?? []) as Array<{ tag?: string; price?: number; bull?: boolean }>;
      ctx.save();
      ctx.font = "bold 10px ui-monospace, monospace";
      ctx.textAlign = "center";
      for (let i = Math.max(0, range.from); i <= Math.min(result.length - 1, range.to); i++) {
        const item = result[i];
        if (!item?.tag || item.price === undefined) continue;
        const x = xAxis.convertToPixel(i);
        const y = yAxis.convertToPixel(item.price) + (item.bull ? 14 : -14);
        ctx.fillStyle = item.bull ? "#22c55e" : "#ef4444";
        ctx.fillText(item.tag, x, y);
      }
      ctx.restore();
      return false;
    },
  });

  kc.registerIndicator({
    name: "MX_STC",
    shortName: "STC",
    series: "normal",
    calcParams: [10],
    figures: [{ key: "stc", title: "STC: ", type: "line" }],
    calc: (dataList, indicator) => {
      const cycle = Math.max(4, Number(indicator.calcParams[0] ?? 10));
      const closes = dataList.map((d) => d.close);
      const emaFast = calcEMA(closes, 23);
      const emaSlow = calcEMA(closes, 50);
      const macd = emaFast.map((v, i) => v - emaSlow[i]);
      const k1: number[] = [];
      let d1 = 50;
      const k2: number[] = [];
      let stc = 50;
      return macd.map((m, i) => {
        const w1 = macd.slice(Math.max(0, i - cycle + 1), i + 1);
        const lo1 = Math.min(...w1);
        const hi1 = Math.max(...w1);
        const fk = hi1 > lo1 ? ((m - lo1) / (hi1 - lo1)) * 100 : 50;
        k1.push(fk);
        d1 = 0.5 * fk + 0.5 * d1;
        k2.push(d1);
        const w2 = k2.slice(Math.max(0, i - cycle + 1), i + 1);
        const lo2 = Math.min(...w2);
        const hi2 = Math.max(...w2);
        const fkk = hi2 > lo2 ? ((d1 - lo2) / (hi2 - lo2)) * 100 : 50;
        stc = 0.5 * fkk + 0.5 * stc;
        return i < cycle ? {} : { stc: Number(stc.toFixed(2)) };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_CONNORS_RSI",
    shortName: "CRSI",
    series: "normal",
    calcParams: [14],
    figures: [{ key: "crsi", title: "CRSI: ", type: "line" }],
    calc: (dataList, indicator) => {
      const lookback = Math.max(10, Number(indicator.calcParams[0] ?? 14));
      const closes = dataList.map((d) => d.close);
      const rsi3 = calcRSIValues(closes, 3);
      const streaks: number[] = [0];
      const roc1: number[] = [0];
      for (let i = 1; i < closes.length; i++) {
        const prev = streaks[i - 1];
        if (closes[i] > closes[i - 1]) streaks.push(prev > 0 ? prev + 1 : 1);
        else if (closes[i] < closes[i - 1]) streaks.push(prev < 0 ? prev - 1 : -1);
        else streaks.push(0);
        roc1.push(closes[i - 1] > 0 ? (closes[i] - closes[i - 1]) / closes[i - 1] : 0);
      }
      const streakRsi = calcRSIValues(streaks, 2);
      return dataList.map((_, i) => {
        if (i < lookback || rsi3[i] === undefined || streakRsi[i] === undefined) return {};
        const win = roc1.slice(Math.max(1, i - lookback + 1), i + 1);
        const below = win.filter((x) => x < roc1[i]).length;
        const pctRank = (below / win.length) * 100;
        return { crsi: Number(((rsi3[i]! + streakRsi[i]! + pctRank) / 3).toFixed(2)) };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_COPPOCK",
    shortName: "COPP",
    series: "normal",
    calcParams: [14],
    figures: [{ key: "copp", title: "Coppock: ", type: "line" }],
    calc: (dataList, indicator) => {
      const len = Math.max(5, Number(indicator.calcParams[0] ?? 14));
      const len2 = Math.max(3, Math.round(len * 0.78));
      const rocSum = dataList.map((d, i) => {
        if (i < len) return undefined;
        const r1 = dataList[i - len].close > 0 ? ((d.close - dataList[i - len].close) / dataList[i - len].close) * 100 : 0;
        const r2 = dataList[i - len2].close > 0 ? ((d.close - dataList[i - len2].close) / dataList[i - len2].close) * 100 : 0;
        return r1 + r2;
      });
      const wma = calcWMA(rocSum, 10);
      return wma.map((v) => (v === undefined ? {} : { copp: Number(v.toFixed(2)) }));
    },
  });

  kc.registerIndicator({
    name: "MX_DPO",
    shortName: "DPO",
    series: "normal",
    calcParams: [20],
    figures: [{ key: "dpo", title: "DPO: ", type: "line" }],
    calc: (dataList, indicator) => {
      const n = Math.max(4, Math.round(Number(indicator.calcParams[0] ?? 20)));
      const shift = Math.floor(n / 2) + 1;
      const smas = calcSMA(dataList.map((d) => d.close), n);
      return dataList.map((d, i) => {
        const sma = i >= shift ? smas[i - shift] : undefined;
        return sma === undefined ? {} : { dpo: d.close - sma };
      });
    },
  });

  kc.registerIndicator({
    name: "MX_EOM",
    shortName: "EOM",
    series: "normal",
    calcParams: [14],
    figures: [{ key: "eom", title: "EOM: ", type: "line" }],
    calc: (dataList, indicator) => {
      const len = Math.max(2, Number(indicator.calcParams[0] ?? 14));
      const raw: Array<number | undefined> = dataList.map((d, i) => {
        if (i === 0) return undefined;
        const prev = dataList[i - 1];
        const midMove = (d.high + d.low) / 2 - (prev.high + prev.low) / 2;
        const hl = Math.max(1e-9, d.high - d.low);
        const boxRatio = Math.max(1e-9, ((d.volume ?? 1) / 1e6) / hl);
        return midMove / boxRatio;
      });
      const sm = calcSMA(raw.map((v) => v ?? 0), len);
      return sm.map((v, i) => (i < len ? {} : { eom: v }));
    },
  });

  kc.registerIndicator({
    name: "MX_ELDER_RAY",
    shortName: "ERAY",
    series: "normal",
    calcParams: [13],
    figures: [
      { key: "bull", title: "Bull: ", type: "bar" },
      { key: "bear", title: "Bear: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const len = Math.max(2, Number(indicator.calcParams[0] ?? 13));
      const ema = calcEMA(dataList.map((d) => d.close), len);
      return dataList.map((d, i) => (i < len ? {} : { bull: d.high - ema[i], bear: d.low - ema[i] }));
    },
  });

  kc.registerIndicator({
    name: "MX_FORCE_INDEX",
    shortName: "FI",
    series: "normal",
    calcParams: [13],
    figures: [{ key: "fi", title: "Force: ", type: "line" }],
    calc: (dataList, indicator) => {
      const len = Math.max(2, Number(indicator.calcParams[0] ?? 13));
      const raw = dataList.map((d, i) => (i === 0 ? 0 : (d.close - dataList[i - 1].close) * (d.volume ?? 0)));
      const ema = calcEMA(raw, len);
      return ema.map((fi, i) => (i < len ? {} : { fi }));
    },
  });

  kc.registerIndicator({
    name: "MX_KVO",
    shortName: "KVO",
    series: "normal",
    calcParams: [34],
    figures: [
      { key: "kvo", title: "KVO: ", type: "line" },
      { key: "sig", title: "Sig: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const fastLen = Math.max(5, Number(indicator.calcParams[0] ?? 34));
      const slowLen = Math.max(fastLen + 5, 55);
      const vf: number[] = dataList.map((d, i) => {
        if (i === 0) return 0;
        const hlc = d.high + d.low + d.close;
        const phlc = dataList[i - 1].high + dataList[i - 1].low + dataList[i - 1].close;
        const trend = hlc >= phlc ? 1 : -1;
        const dm = d.high - d.low;
        return trend * (d.volume ?? 0) * Math.abs(dm > 0 ? 1 : 0.1);
      });
      const emaF = calcEMA(vf, fastLen);
      const emaS = calcEMA(vf, slowLen);
      const kvoSeries = emaF.map((f, i) => f - emaS[i]);
      const sigSeries = calcEMA(kvoSeries, 13);
      return dataList.map((_, i) => (i < fastLen ? {} : { kvo: kvoSeries[i], sig: sigSeries[i] }));
    },
  });

  kc.registerIndicator({
    name: "MX_FOOTPRINT",
    shortName: "FP",
    series: "normal",
    calcParams: [6, 3],
    figures: [
      { key: "buyVol", title: "Buy: ", type: "bar" },
      { key: "delta", title: "Delta: ", type: "line" },
    ],
    calc: (dataList, indicator) => {
      const levels = Math.max(3, Math.min(12, Math.round(Number(indicator.calcParams[0] ?? 6))));
      const ratio = Math.max(1.5, Number(indicator.calcParams[1] ?? 3));
      const ext = indicator.extendData as { lowerTfBars?: OhlcBarInput[] } | undefined;
      return computeFootprintSeries(dataList, levels, ratio, ext?.lowerTfBars);
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as FootprintBarResult[];
      const dataList = chart.getDataList();
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      if (to < from) return false;
      const barStepPx =
        to > from
          ? Math.abs(xAxis.convertToPixel(from + 1) - xAxis.convertToPixel(from))
          : 12;
      const isPricePane = indicator.paneId === "candle_pane";
      const showNumericCells = barStepPx >= 42;

      ctx.save();
      const compactVol = (v: number) =>
        v >= 1_000_000 ? `${(v / 1_000_000).toFixed(1)}M` : v >= 1_000 ? `${(v / 1_000).toFixed(1)}k` : v.toFixed(0);

      for (let i = from; i <= to; i++) {
        const r = rows[i];
        const bar = dataList[i];
        if (!r || !bar || !r.buckets?.length) continue;
        const x = xAxis.convertToPixel(i);
        const topY = isPricePane
          ? yAxis.convertToPixel(bar.high)
          : yAxis.convertToPixel(Math.max(r.buyVol, Math.abs(r.delta), 1));
        const bottomY = isPricePane ? yAxis.convertToPixel(bar.low) : yAxis.convertToPixel(0);
        const totalH = Math.max(12, Math.abs(bottomY - topY));
        const bucketCount = r.buckets.length;
        const stepH = totalH / bucketCount;
        const cellW = showNumericCells ? Math.max(36, Math.min(68, barStepPx - 4)) : Math.max(4, Math.min(18, barStepPx * 0.72));

        for (let lv = 0; lv < bucketCount; lv++) {
          const b = r.buckets[bucketCount - 1 - lv];
          const py = Math.min(topY, bottomY) + lv * stepH;
          const cellH = Math.max(2, stepH - 1);

          if (!showNumericCells) {
            ctx.fillStyle =
              b.imbalance === "buy"
                ? "rgba(34, 197, 94, 0.9)"
                : b.imbalance === "sell"
                  ? "rgba(239, 68, 68, 0.9)"
                  : b.delta >= 0
                    ? "rgba(34, 197, 94, 0.45)"
                    : "rgba(239, 68, 68, 0.45)";
            ctx.fillRect(x - cellW / 2, py, cellW, cellH);
            if (b.isPoc) {
              ctx.strokeStyle = "#f59e0b";
              ctx.lineWidth = 1;
              ctx.strokeRect(x - cellW / 2, py, cellW, cellH);
            }
          } else {
            ctx.fillStyle =
              b.imbalance === "buy"
                ? "rgba(34, 197, 94, 0.34)"
                : b.imbalance === "sell"
                  ? "rgba(239, 68, 68, 0.34)"
                  : "rgba(15, 23, 42, 0.55)";
            ctx.fillRect(x - cellW / 2, py, cellW, cellH);
            if (b.isPoc) {
              ctx.strokeStyle = "#f59e0b";
              ctx.lineWidth = 1.4;
              ctx.strokeRect(x - cellW / 2, py, cellW, cellH);
            }
            if (stepH >= 10) {
              ctx.font = "9px ui-monospace, SFMono-Regular, Menlo, monospace";
              ctx.textBaseline = "middle";
              ctx.textAlign = "right";
              ctx.fillStyle = b.imbalance === "sell" ? "#fca5a5" : "#f87171";
              ctx.fillText(compactVol(b.sellVol), x - 2, py + cellH / 2);
              ctx.textAlign = "left";
              ctx.fillStyle = b.imbalance === "buy" ? "#86efac" : "#4ade80";
              ctx.fillText(compactVol(b.buyVol), x + 2, py + cellH / 2);
            }
          }
        }
      }
      ctx.restore();
      return false;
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
        status?: string;
        confidence?: number;
        selected?: boolean;
        theme?: "dark" | "light";
        labelOffsetY?: number;
      };
      const color = ext.color || "#7c3aed";
      const isMitigated = ext.status === "mitigated";
      const isSelected = Boolean(ext.selected);
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const width = Math.max(24, Math.abs(p2.x - p1.x));
      const height = Math.max(8, Math.abs(p2.y - p1.y));
      const confTag = typeof ext.confidence === "number" ? ` · ${ext.confidence}%` : "";
      const alphaHex = isSelected ? "26" : isMitigated ? "0a" : "16";
      const tagText = isSelected
        ? `${ext.type ? `[${ext.type}] ` : ""}${ext.label || "Zone"}${confTag}`
        : `${ext.type || "ZONE"}`;

      return [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: {
            style: "stroke_fill",
            color: `${color}${alphaHex}`,
            borderColor: `${color}${isMitigated ? "66" : "bb"}`,
            borderSize: isSelected ? 1.8 : 1,
            borderStyle: isMitigated ? "dashed" : "solid",
          },
        },
        {
          type: "rect",
          ignoreEvent: true,
          attrs: { x: x + width - (isSelected ? 4 : 3), y, width: isSelected ? 4 : 3, height },
          styles: {
            style: "fill",
            color: `${color}${isMitigated ? "88" : "dd"}`,
          },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: Math.max(x + 6, x + width - 8),
            y: y + 6 + (ext.labelOffsetY ?? 0),
            text: tagText,
            align: "right",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: isSelected ? 12 : 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: `${color}${isSelected ? "f2" : isMitigated ? "88" : "cc"}`,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "aiElliottWave",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const dataList = chart.getDataList?.() ?? [];
      if (!dataList.length) return [];
      const ext = (overlay.extendData || {}) as {
        points?: Array<{ label: string; price: number; timestamp: number; kind: "high" | "low"; fibRatioLabel?: string }>;
        projectedPoints?: Array<{ label: string; price: number; timestamp: number; kind: "high" | "low"; fibRatioLabel?: string }>;
        subWaves?: Array<{ label: string; price: number; timestamp: number; kind: "high" | "low" }>;
        channel?: {
          baseStart: { timestamp: number; price: number };
          baseEnd: { timestamp: number; price: number };
          parallelStart: { timestamp: number; price: number };
          parallelEnd: { timestamp: number; price: number };
        } | null;
        direction?: "bullish" | "bearish";
        degree?: string;
        isAlternate?: boolean;
        selected?: boolean;
        theme?: "dark" | "light";
      };
      const isLight = ext.theme === "light";
      const pts = ext.points ?? [];
      if (pts.length < 2) return [];

      const n = dataList.length;
      const xLast = xAxis.convertToPixel(n - 1);
      const xPrev = xAxis.convertToPixel(Math.max(0, n - 2));
      const barPx = Math.max(4, Math.abs(xLast - xPrev));
      const stepMs = n > 1 ? Math.max(60_000, dataList[n - 1].timestamp - dataList[Math.max(0, n - 2)].timestamp) : 3_600_000;
      const lastTs = dataList[n - 1].timestamp;

      const toPixelPt = (p: { timestamp: number; price: number }) => {
        let idx = -1;
        if (p.timestamp <= lastTs) {
          for (let i = 0; i < n; i++) {
            if (dataList[i].timestamp >= p.timestamp) {
              idx = i;
              break;
            }
          }
          if (idx < 0) idx = 0;
          return { x: xAxis.convertToPixel(idx), y: yAxis.convertToPixel(p.price) };
        }
        const barsAhead = (p.timestamp - lastTs) / stepMs;
        return { x: xLast + barsAhead * barPx, y: yAxis.convertToPixel(p.price) };
      };

      const baseColor = ext.isAlternate
        ? (isLight ? "#d97706" : "#f59e0b")
        : ext.direction === "bearish"
          ? (isLight ? "#e11d48" : "#f43f5e")
          : (isLight ? "#6d28d9" : "#8b5cf6");
      const lineSize = ext.selected ? 2.8 : ext.isAlternate ? 1.6 : 2.2;
      const waveCoords = pts.map(toPixelPt);
      const figures: any[] = [];

      // Multi-degree Elliott parallel trend channel (0-2/1 or 2-4/3)
      if (ext.channel && !ext.isAlternate) {
        const chB0 = toPixelPt(ext.channel.baseStart);
        const chB1 = toPixelPt(ext.channel.baseEnd);
        const chP0 = toPixelPt(ext.channel.parallelStart);
        const chP1 = toPixelPt(ext.channel.parallelEnd);
        figures.push({
          type: "polygon",
          ignoreEvent: true,
          attrs: { coordinates: [chB0, chB1, chP1, chP0] },
          styles: { style: "fill", color: `${baseColor}12` },
        });
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [chB0, chB1] },
            styles: { color: `${baseColor}88`, size: 1.1, style: "dashed", dashedValue: [4, 4] },
          },
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [chP0, chP1] },
            styles: { color: `${baseColor}88`, size: 1.1, style: "dashed", dashedValue: [4, 4] },
          }
        );
      }

      figures.push({
        type: "line",
        attrs: { coordinates: waveCoords },
        styles: {
          color: baseColor,
          size: lineSize,
          style: ext.isAlternate ? "dashed" : "solid",
          dashedValue: [5, 4],
        },
      });

      // Sub-wave multi-degree tags ((i)-(v) / (a)-(c))
      if (!ext.isAlternate && Array.isArray(ext.subWaves)) {
        ext.subWaves.slice(0, 14).forEach((sw) => {
          const sc = toPixelPt(sw);
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: sc.x,
              y: sw.kind === "high" ? sc.y - 10 : sc.y + 8,
              text: sw.label,
              align: "center",
            },
            styles: {
              style: "fill",
              color: isLight ? "#475569" : "#cbd5e1",
              size: 10,
              weight: "600",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: "transparent",
            },
          });
        });
      }

      // Projected dashed continuation leg(s)
      const proj = ext.projectedPoints ?? [];
      if (proj.length > 0 && waveCoords.length > 0) {
        const projCoords = [waveCoords[waveCoords.length - 1], ...proj.map(toPixelPt)];
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: projCoords },
          styles: {
            color: baseColor,
            size: 1.6,
            style: "dashed",
            dashedValue: [4, 4],
          },
        });
        proj.forEach((pp, pIdx) => {
          const pc = projCoords[pIdx + 1];
          const isHigh = pp.kind === "high";
          figures.push({
            type: "circle",
            ignoreEvent: true,
            attrs: { x: pc.x, y: pc.y, r: 4 },
            styles: { style: "stroke", color: baseColor, borderSize: 1.6 },
          });
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: pc.x,
              y: isHigh ? pc.y - 19 : pc.y + 10,
              text: ext.selected && pp.fibRatioLabel ? `${pp.label} ${pp.fibRatioLabel}` : pp.label,
              align: "center",
            },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 11,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: `${baseColor}dd`,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 4,
            },
          });
        });
      }

      // Confirmed wave vertex tags + midpoint Fib ratio pills
      pts.forEach((pt, idx) => {
        const c = waveCoords[idx];
        const isHigh = pt.kind === "high";
        const tag = ext.degree === "Primary" ? `((${pt.label}))` : ext.degree === "Minor" ? pt.label : `(${pt.label})`;
        figures.push({
          type: "circle",
          attrs: { x: c.x, y: c.y, r: 4.5 },
          styles: { style: "fill", color: baseColor },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: c.x,
            y: isHigh ? c.y - 20 : c.y + 10,
            text: tag,
            align: "center",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 12,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: baseColor,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
        if (ext.selected && pt.fibRatioLabel && idx > 0) {
          const prevC = waveCoords[idx - 1];
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: (prevC.x + c.x) / 2,
              y: (prevC.y + c.y) / 2 - 10,
              text: pt.fibRatioLabel,
              align: "center",
            },
            styles: {
              style: "fill",
              color: isLight ? "#0f172a" : "#eef2f7",
              size: 11,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: isLight ? "rgba(241, 245, 249, 0.94)" : "rgba(15, 17, 23, 0.88)",
              borderColor: baseColor,
              borderSize: 1,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          });
        }
      });

      return figures.length > 0 ? figures : (coordinates.length ? [] : []);
    },
  });

  kc.registerOverlay({
    name: "aiHarmonicPattern",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const dataList = chart.getDataList?.() ?? [];
      if (!dataList.length) return [];
      const ext = (overlay.extendData || {}) as {
        pattern?: string;
        direction?: "bullish" | "bearish";
        status?: "completed" | "forming";
        accuracyScore?: number;
        points?: Array<{ label: string; price: number; timestamp: number; kind: "high" | "low"; projected?: boolean }>;
        ratios?: Array<{ leg: string; actual: number; passed: boolean }>;
        prz?: { low: number; high: number; center: number };
        invalidationPrice?: number;
        tp1?: number;
        tp2?: number;
        formingDTarget?: { low: number; high: number; projectedPrice: number; projectedTime: number } | null;
        isAlternate?: boolean;
        selected?: boolean;
        showInvalidation?: boolean;
        hideInvalidationLabel?: boolean;
        symbol?: string;
        theme?: "dark" | "light";
      };
      const pts = ext.points ?? [];
      if (pts.length < 4) return [];

      const isLight = ext.theme === "light";
      const isBull = ext.direction !== "bearish";
      const isForming = ext.status === "forming";
      const isAlt = Boolean(ext.isAlternate);

      const n = dataList.length;
      const xLast = xAxis.convertToPixel(n - 1);
      const xPrev = xAxis.convertToPixel(Math.max(0, n - 2));
      const barPx = Math.max(4, Math.abs(xLast - xPrev));
      const stepMs = n > 1 ? Math.max(60_000, dataList[n - 1].timestamp - dataList[Math.max(0, n - 2)].timestamp) : 3_600_000;
      const lastTs = dataList[n - 1].timestamp;

      const toPixelPt = (p: { timestamp: number; price: number }) => {
        if (p.timestamp <= lastTs) {
          let idx = 0;
          for (let i = 0; i < n; i++) {
            if (dataList[i].timestamp >= p.timestamp) {
              idx = i;
              break;
            }
          }
          return { x: xAxis.convertToPixel(idx), y: yAxis.convertToPixel(p.price) };
        }
        const barsAhead = (p.timestamp - lastTs) / stepMs;
        return { x: xLast + barsAhead * barPx, y: yAxis.convertToPixel(p.price) };
      };

      const baseColor = isAlt
        ? (isLight ? "#d97706" : "#f59e0b")
        : isBull
          ? (isLight ? "#059669" : "#10b981")
          : (isLight ? "#e11d48" : "#f43f5e");
      const fillAlpha = isAlt ? "14" : ext.selected ? "30" : "22";
      const coords = pts.map(toPixelPt);
      const figures: any[] = [];

      // 1. Shaded triangles (X-A-B & B-C-D for 5pt; A-B-C & B-C-D for 4pt; 0-1-A, A-2-B, 2-B-3 for 6pt)
      if (coords.length === 5) {
        figures.push(
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[0], coords[1], coords[2]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } },
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[2], coords[3], coords[4]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } }
        );
      } else if (coords.length === 4) {
        figures.push(
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[0], coords[1], coords[2]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } },
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[1], coords[2], coords[3]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } }
        );
      } else if (coords.length >= 6) {
        figures.push(
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[0], coords[1], coords[2]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } },
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[2], coords[3], coords[4]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } },
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[3], coords[4], coords[5]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } }
        );
      }

      // 2. Internal structural dashed diagonals (X-B, A-C, B-D / X-D)
      const internalPairs: Array<[number, number]> =
        coords.length >= 5
          ? [[0, 2], [1, 3], [2, 4], [0, 4]]
          : [[0, 2], [1, 3]];
      for (const [iA, iB] of internalPairs) {
        if (coords[iA] && coords[iB]) {
          figures.push({
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [coords[iA], coords[iB]] },
            styles: { color: `${baseColor}77`, size: 1, style: "dashed", dashedValue: [4, 4] },
          });
        }
      }

      // 3. Main pattern legs (solid confirmed legs, dashed forming final leg)
      const lastPtProjected = Boolean(pts[pts.length - 1]?.projected);
      const confirmedCoords = lastPtProjected ? coords.slice(0, -1) : coords;
      if (confirmedCoords.length >= 2) {
        figures.push({
          type: "line",
          attrs: { coordinates: confirmedCoords },
          styles: {
            color: baseColor,
            size: ext.selected ? 2.6 : isAlt ? 1.6 : 2.1,
            style: isAlt ? "dashed" : "solid",
            dashedValue: [5, 4],
          },
        });
      }
      if (lastPtProjected && coords.length >= 2) {
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [coords[coords.length - 2], coords[coords.length - 1]] },
          styles: { color: baseColor, size: 1.8, style: "dashed", dashedValue: [5, 4] },
        });
      }

      // 4. Leg Fibonacci ratio labels
      const getLegEndpoints = (leg: string): [number, number] | null => {
        if (coords.length === 5) {
          if (leg === "AB/XA") return [1, 2];
          if (leg === "BC/AB") return [2, 3];
          if (leg === "CD/BC" || leg === "CD/XC") return [3, 4];
          if (leg === "AD/XA") return [0, 4];
          if (leg === "XC/XA") return [0, 3];
        } else if (coords.length === 4) {
          if (leg === "BC/AB") return [1, 2];
          if (leg === "CD/BC") return [2, 3];
          if (leg === "CD/AB") return [0, 3];
        } else if (coords.length >= 6) {
          if (leg === "R1") return [1, 2];
          if (leg === "D2") return [2, 3];
          if (leg === "R2") return [3, 4];
          if (leg === "D3") return [4, 5];
        }
        return null;
      };

      if (!isAlt && ext.ratios?.length) {
        ext.ratios.forEach((r) => {
          const pair = getLegEndpoints(r.leg);
          if (!pair) return;
          const pA = coords[pair[0]];
          const pB = coords[pair[1]];
          if (!pA || !pB) return;
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: (pA.x + pB.x) / 2,
              y: (pA.y + pB.y) / 2 - 8,
              text: `${r.leg} ${r.actual.toFixed(3)}`,
              align: "center",
              baseline: "middle",
            },
            styles: {
              style: "fill",
              color: isLight ? "#0f172a" : "#eef2f7",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: isLight ? "rgba(248, 250, 252, 0.92)" : "rgba(15, 17, 23, 0.88)",
              borderColor: baseColor,
              borderSize: 1,
              paddingLeft: 4,
              paddingRight: 4,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          });
        });
      }

      // 5. Vertex dots & X-A-B-C-D badges
      pts.forEach((pt, idx) => {
        const c = coords[idx];
        const isHigh = pt.kind === "high";
        const isProj = Boolean(pt.projected);
        figures.push({
          type: "circle",
          attrs: { x: c.x, y: c.y, r: isProj ? 5 : 4.2 },
          styles: { style: isProj ? "stroke" : "fill", color: baseColor, borderSize: 1.8 },
        });
        const badgeText =
          idx === pts.length - 1 && ext.pattern
            ? `${pt.label}${isProj ? "*" : ""} · ${ext.pattern} ${ext.accuracyScore ?? ""}%`
            : pt.label;
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: c.x,
            y: isHigh ? c.y - 18 : c.y + 12,
            text: badgeText.trim(),
            align: "center",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: isProj ? (isLight ? "#d97706" : "#f59e0b") : baseColor,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      });

      // 6. PRZ cluster box / Forming D-zone target + TP1 / TP2 + Invalidation line
      if (!isAlt && ext.prz) {
        const dCoord = coords[coords.length - 1];
        const cCoord = coords[coords.length - 2];
        const boxStartX = isForming ? Math.min(dCoord.x - barPx * 3, cCoord.x + barPx * 2) : dCoord.x - barPx * 2;
        const boxEndX = Math.max(dCoord.x + barPx * 10, boxStartX + 110);
        const yPrzHigh = yAxis.convertToPixel(ext.prz.high);
        const yPrzLow = yAxis.convertToPixel(ext.prz.low);
        const przColor = isForming ? "#f59e0b" : baseColor;

        figures.push(
          {
            type: "rect",
            ignoreEvent: true,
            attrs: {
              x: boxStartX,
              y: Math.min(yPrzHigh, yPrzLow),
              width: Math.max(40, boxEndX - boxStartX),
              height: Math.max(8, Math.abs(yPrzLow - yPrzHigh)),
            },
            styles: {
              style: "stroke_fill",
              color: `${przColor}24`,
              borderColor: przColor,
              borderSize: 1.2,
              borderStyle: isForming ? "dashed" : "solid",
              borderDashedValue: [4, 3],
            },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: boxEndX - 4,
              y: Math.min(yPrzHigh, yPrzLow) - 10,
              text: isForming
                ? `D-TARGET ${formatAIPricePlain(ext.prz.low, ext.symbol)}–${formatAIPricePlain(ext.prz.high, ext.symbol)}`
                : `PRZ ${formatAIPricePlain(ext.prz.low, ext.symbol)}–${formatAIPricePlain(ext.prz.high, ext.symbol)}`,
              align: "right",
            },
            styles: {
              style: "fill",
              color: isForming ? "#0f172a" : "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: przColor,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 4,
            },
          }
        );

        const targetStartX = dCoord.x;
        const targetEndX = Math.max(boxEndX + 24, dCoord.x + 125);
        const drawTarget = (price: number | undefined, label: string, color: string, bg: string) => {
          if (!price || !Number.isFinite(price) || price <= 0) return;
          const yT = yAxis.convertToPixel(price);
          figures.push(
            {
              type: "line",
              ignoreEvent: true,
              attrs: { coordinates: [{ x: targetStartX, y: yT }, { x: targetEndX, y: yT }] },
              styles: { color, size: 1.2, style: "dashed", dashedValue: [4, 3] },
            },
            {
              type: "text",
              ignoreEvent: true,
              attrs: { x: targetEndX - 4, y: yT, text: `${label} ${formatAIPricePlain(price, ext.symbol)}`, align: "right", baseline: "middle" },
              styles: {
                style: "fill",
                color: "#ffffff",
                size: 10,
                weight: "bold",
                family: '"IBM Plex Mono", ui-monospace, monospace',
                backgroundColor: bg,
                paddingLeft: 5,
                paddingRight: 5,
                paddingTop: 1,
                paddingBottom: 1,
                borderRadius: 3,
              },
            }
          );
        };

        drawTarget(ext.tp1, "TP1 0.382 AD", "rgba(34, 197, 94, 0.85)", isLight ? "rgba(21, 128, 61, 0.92)" : "rgba(22, 163, 74, 0.9)");
        drawTarget(ext.tp2, "TP2 0.618 AD", "rgba(16, 185, 129, 0.9)", isLight ? "rgba(4, 120, 87, 0.94)" : "rgba(5, 150, 105, 0.92)");

        if (ext.showInvalidation !== false && !ext.hideInvalidationLabel && ext.invalidationPrice && ext.invalidationPrice > 0) {
          drawTarget(ext.invalidationPrice, "INV", "rgba(239, 68, 68, 0.85)", isLight ? "rgba(185, 28, 28, 0.94)" : "rgba(220, 38, 38, 0.92)");
        }
      }

      return figures.length > 0 ? figures : (coordinates.length ? [] : []);
    },
  });

  kc.registerOverlay({
    name: "aiInvalidationLine",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const y = coordinates[0].y;
      const val = Number(overlay.points?.[0]?.value ?? 0);
      const ext = (overlay.extendData || {}) as { labelOffsetY?: number; symbol?: string; theme?: "dark" | "light" };
      const labelY = y - 10 + (ext.labelOffsetY ?? 0);
      const isLight = ext.theme === "light";
      return [
        {
          type: "line",
          attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { style: "dashed", color: isLight ? "rgba(185, 28, 28, 0.78)" : "rgba(239, 68, 68, 0.78)", size: 1.3, dashedValue: [6, 4] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: Math.max(8, bounding.width - 10),
            y: labelY,
            text: `INV ${formatAIPricePlain(val, ext.symbol)}`,
            align: "right",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: isLight ? "rgba(185, 28, 28, 0.94)" : "rgba(220, 38, 38, 0.92)",
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "aiStructureBreak",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ext = (overlay.extendData || {}) as {
        kind?: "BOS" | "CHoCH";
        direction?: "bullish" | "bearish";
        swingTag?: string;
        hideSwingTag?: boolean;
        theme?: "dark" | "light";
      };
      const isLight = ext.theme === "light";
      const bull = ext.direction !== "bearish";
      const color = bull ? (isLight ? "#15803d" : "#22c55e") : (isLight ? "#b91c1c" : "#ef4444");
      const midX = (p1.x + p2.x) / 2;
      const figures: any[] = [
        {
          type: "line",
          attrs: { coordinates: [{ x: p1.x, y: p1.y }, { x: p2.x, y: p1.y }] },
          styles: { color, size: 1.4, style: "dashed", dashedValue: [4, 3] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: midX,
            y: bull ? p1.y - 13 : p1.y + 5,
            text: ext.kind || "BOS",
            align: "center",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
      ];
      if (ext.swingTag && !ext.hideSwingTag) {
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: p1.x,
            y: bull ? p1.y + 8 : p1.y - 16,
            text: ext.swingTag,
            align: "center",
          },
          styles: {
            style: "fill",
            color,
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: isLight ? "rgba(255, 255, 255, 0.92)" : "rgba(15, 17, 23, 0.88)",
            borderColor: color,
            borderSize: 1,
            paddingLeft: 5,
            paddingRight: 5,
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
    name: "aiFibLevels",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis || coordinates.length < 2) return [];
      const ext = (overlay.extendData || {}) as {
        levels?: Array<{ ratio: number; label: string; price: number; isGolden?: boolean }>;
        symbol?: string;
        theme?: "dark" | "light";
      };
      const isLight = ext.theme === "light";
      const levels = ext.levels ?? [];
      if (!levels.length) return [];
      const x1 = Math.min(coordinates[0].x, coordinates[1].x);
      const x2 = Math.max(coordinates[0].x, coordinates[1].x, x1 + 96);
      const figures: any[] = [];
      const l618 = levels.find((l) => l.ratio === 0.618);
      const l786 = levels.find((l) => l.ratio === 0.786);
      if (l618 && l786) {
        const yA = yAxis.convertToPixel(l618.price);
        const yB = yAxis.convertToPixel(l786.price);
        figures.push({
          type: "rect",
          ignoreEvent: true,
          attrs: {
            x: x1,
            y: Math.min(yA, yB),
            width: x2 - x1,
            height: Math.max(4, Math.abs(yB - yA)),
          },
          styles: {
            style: "fill",
            color: "rgba(168, 85, 247, 0.08)",
          },
        });
      }

      const yRawItems = levels.map((lv, idx) => ({
        id: `fib-${idx}`,
        y: yAxis.convertToPixel(lv.price),
      }));
      const yOffsets = solvePixelYCollisions(yRawItems, 18);

      levels.forEach((lv, idx) => {
        const y = yRawItems[idx].y;
        const offsetY = yOffsets[`fib-${idx}`] ?? 0;
        const color = lv.isGolden
          ? (isLight ? "#7e22ce" : "#d8b4fe")
          : (isLight ? "#334155" : "#cbd5e1");
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y }, { x: x2, y }] },
          styles: {
            color: lv.isGolden ? "rgba(168, 85, 247, 0.78)" : "rgba(148,163,184,0.42)",
            size: lv.isGolden ? 1.3 : 1,
            style: "dashed",
            dashedValue: [4, 4],
          },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: x2 - 6,
            y: y + offsetY - 9,
            text: `${lv.label} · ${formatAIPricePlain(lv.price, ext.symbol)}`,
            align: "right",
          },
          styles: {
            style: "fill",
            color,
            size: 11,
            weight: lv.isGolden ? "bold" : "normal",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: isLight ? "rgba(248, 250, 252, 0.9)" : "rgba(15, 17, 23, 0.84)",
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        });
      });
      return figures;
    },
  });

  kc.registerOverlay({
    name: "aiTradeSetup",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay, yAxis }) => {
      if (coordinates.length < 2 || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        direction: "long" | "short";
        entry: number;
        stopLoss: number;
        tp1: number;
        tp2: number;
        riskReward: number;
        symbol?: string;
        theme?: "dark" | "light";
        labelOffsets?: { entry?: number; sl?: number; tp1?: number; tp2?: number };
      };
      const isLight = ext.theme === "light";
      const x1 = Math.min(coordinates[0].x, coordinates[1].x);
      const x2 = Math.min(x1 + 170, Math.max(coordinates[0].x, coordinates[1].x, x1 + 104));
      const w = x2 - x1;
      const yE = yAxis.convertToPixel(ext.entry);
      const ySL = yAxis.convertToPixel(ext.stopLoss);
      const yTP1 = yAxis.convertToPixel(ext.tp1);
      const yTP2 = yAxis.convertToPixel(ext.tp2);
      const fmtP = (p: number) => formatAIPricePlain(p, ext.symbol);
      const offs = ext.labelOffsets || {};

      return [
        // Reward area (Entry -> TP2)
        {
          type: "rect",
          attrs: { x: x1, y: Math.min(yE, yTP2), width: w, height: Math.max(6, Math.abs(yTP2 - yE)) },
          styles: { style: "stroke_fill", color: "rgba(34, 197, 94, 0.08)", borderColor: "rgba(34, 197, 94, 0.58)", borderSize: 1, borderStyle: "dashed", borderDashedValue: [4, 3] },
        },
        // Risk area (Entry -> SL)
        {
          type: "rect",
          attrs: { x: x1, y: Math.min(yE, ySL), width: w, height: Math.max(6, Math.abs(ySL - yE)) },
          styles: { style: "stroke_fill", color: "rgba(239, 68, 68, 0.08)", borderColor: "rgba(239, 68, 68, 0.58)", borderSize: 1, borderStyle: "dashed", borderDashedValue: [4, 3] },
        },
        // Entry line
        {
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y: yE }, { x: x2, y: yE }] },
          styles: { color: "#06b6d4", size: 1.6 },
        },
        // TP1 inner guide
        {
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y: yTP1 }, { x: x2, y: yTP1 }] },
          styles: { color: "rgba(34, 197, 94, 0.78)", size: 1.2, style: "dashed", dashedValue: [4, 3] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: yE + (offs.entry ?? 0), text: `ENTRY ${fmtP(ext.entry)} · 1:${ext.riskReward}`, align: "right", baseline: "middle" },
          styles: { style: "fill", color: "#ffffff", size: 11, weight: "bold", family: '"IBM Plex Mono", ui-monospace, monospace', backgroundColor: "rgba(8, 145, 178, 0.94)", paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: yTP1 + (offs.tp1 ?? 0), text: `TP1 ${fmtP(ext.tp1)}`, align: "right", baseline: "middle" },
          styles: { style: "fill", color: isLight ? "#15803d" : "#4ade80", size: 11, weight: "bold", family: '"IBM Plex Mono", ui-monospace, monospace', backgroundColor: isLight ? "rgba(240, 253, 244, 0.94)" : "rgba(15, 17, 23, 0.88)", paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: yTP2 + (offs.tp2 ?? 0), text: `TP2 ${fmtP(ext.tp2)}`, align: "right", baseline: "middle" },
          styles: { style: "fill", color: "#ffffff", size: 11, weight: "bold", family: '"IBM Plex Mono", ui-monospace, monospace', backgroundColor: isLight ? "rgba(21, 128, 61, 0.94)" : "rgba(22, 163, 74, 0.92)", paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: ySL + (offs.sl ?? 0), text: `SL ${fmtP(ext.stopLoss)}`, align: "right", baseline: "middle" },
          styles: { style: "fill", color: "#ffffff", size: 11, weight: "bold", family: '"IBM Plex Mono", ui-monospace, monospace', backgroundColor: isLight ? "rgba(185, 28, 28, 0.94)" : "rgba(220, 38, 38, 0.92)", paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
        },
      ];
    },
  });

  function formatCompactVol(vol: number): string {
    if (!Number.isFinite(vol) || vol <= 0) return "0";
    if (vol >= 1e9) return `${(vol / 1e9).toFixed(2)}B`;
    if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
    if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
    return `${Math.round(vol)}`;
  }

  function formatDurationShort(ms: number): string {
    const totalMin = Math.max(0, Math.round(ms / 60000));
    if (totalMin < 60) return `${totalMin}m`;
    const hrs = Math.floor(totalMin / 60);
    if (hrs < 24) return `${hrs}h ${totalMin % 60}m`;
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h`;
  }

  function summarizeRangeFromChart(chart: any, ts1: number, ts2: number): { bars: number; vol: number; dur: string } {
    const lo = Math.min(ts1, ts2);
    const hi = Math.max(ts1, ts2);
    const list = (chart?.getDataList?.() ?? []) as Array<{ timestamp: number; volume?: number }>;
    let bars = 0;
    let vol = 0;
    for (const b of list) {
      if (b.timestamp >= lo && b.timestamp <= hi) {
        bars++;
        vol += b.volume ?? 0;
      }
    }
    return { bars, vol, dur: formatDurationShort(hi - lo) };
  }

  function buildArrowTip(from: { x: number; y: number }, to: { x: number; y: number }, color: string, size = 1.5) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 6) return null;
    const ux = dx / len;
    const uy = dy / len;
    const headLen = Math.max(8, size * 4.5);
    const halfW = headLen * 0.42;
    return {
      type: "polygon",
      ignoreEvent: true,
      attrs: {
        coordinates: [
          to,
          { x: to.x - ux * headLen + uy * halfW, y: to.y - uy * headLen - ux * halfW },
          { x: to.x - ux * headLen - uy * halfW, y: to.y - uy * headLen + ux * halfW },
        ],
      },
      styles: { style: "fill", color },
    };
  }

  function buildArrowHeadFigures(
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    arrowHead: "none" | "end" | "both" | undefined,
    color: string,
    size = 1.5
  ): any[] {
    if (!arrowHead || arrowHead === "none") return [];
    const out: any[] = [];
    const endTip = buildArrowTip(p1, p2, color, size);
    if (endTip) out.push(endTip);
    if (arrowHead === "both") {
      const startTip = buildArrowTip(p2, p1, color, size);
      if (startTip) out.push(startTip);
    }
    return out;
  }

  kc.registerOverlay({
    name: "mxHorizontalLine",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const y = coordinates[0].y;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        label?: string;
        symbol?: string;
        textAlign?: "start" | "center" | "end";
        textVAlign?: "top" | "middle" | "bottom";
        fontSize?: number;
      };
      const val = Number(overlay.points?.[0]?.value ?? 0);
      const label = (ext.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      const figs: any[] = [
        {
          type: "line",
          attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { color, size, style, dashedValue },
        },
      ];
      if (label) {
        const align = ext.textAlign === "center" ? "center" : ext.textAlign === "end" ? "right" : "left";
        const xPos = align === "center" ? bounding.width / 2 : align === "right" ? Math.max(12, bounding.width - 12) : 12;
        const yOff = ext.textVAlign === "middle" ? 0 : ext.textVAlign === "bottom" ? 13 : -12;
        const priceSuffix = Number.isFinite(val) ? ` (${formatDrawingPrice(val, ext.symbol, chart?.getSymbol?.()?.pricePrecision)})` : "";
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: xPos,
            y: y + yOff,
            text: `${label}${priceSuffix}`,
            align,
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: ext.fontSize ?? 11,
            weight: "bold",
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (!coordinates.length || !isYAxisBadgeEnabled(overlay)) return [];
      const val = Number(overlay.points?.[0]?.value);
      if (!Number.isFinite(val)) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const badge = buildYAxisPriceBadge({
        y: coordinates[0].y,
        price: val,
        color,
        symbol: ext.symbol,
        chart,
        bounding,
        yAxis,
      });
      return badge ? [badge] : [];
    },
  });

  kc.registerOverlay({
    name: "mxVerticalLine",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const x = coordinates[0].x;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        label?: string;
        textVAlign?: "top" | "middle" | "bottom";
        fontSize?: number;
      };
      const label = (ext.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      const figs: any[] = [
        {
          type: "line",
          attrs: { coordinates: [{ x, y: 0 }, { x, y: bounding.height }] },
          styles: { color, size, style, dashedValue },
        },
      ];
      if (label) {
        const yPos = ext.textVAlign === "middle" ? bounding.height / 2 : ext.textVAlign === "bottom" ? Math.max(20, bounding.height - 22) : 22;
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: x + 6, y: yPos, text: label, align: "left", baseline: "middle" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: ext.fontSize ?? 11,
            weight: "bold",
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (!coordinates.length) return [];
      const ts = Number(overlay.points?.[0]?.timestamp);
      if (!Number.isFinite(ts) || ts <= 0) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const badge = buildXAxisDateBadge({ x: coordinates[0].x, timestamp: ts, color, chart, bounding });
      return badge ? [badge] : [];
    },
  });

  function buildLineMidHandle(p1: { x: number; y: number }, p2: { x: number; y: number }, color: string, active: boolean) {
    return {
      type: "circle",
      attrs: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, r: active ? 5 : 3.8 },
      styles: {
        style: "stroke_fill",
        color: active ? "#ffffff" : `${color}cc`,
        borderColor: color,
        borderSize: active ? 2 : 1.4,
      },
    };
  }

  function buildLiveLineAxisYFigures(params: { chart: any; coordinates: any[]; bounding: any; overlay: any; yAxis: any }) {
    const { chart, coordinates, bounding, overlay, yAxis } = params;
    const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
      symbol?: string;
      isHovered?: boolean;
      isSelected?: boolean;
    };
    const isDrawing = typeof overlay.currentStep === "number" && typeof overlay.totalStep === "number" && overlay.currentStep < overlay.totalStep;
    if (!isDrawing && !ext.isHovered) return [];
    if (!isYAxisBadgeEnabled(overlay)) return [];
    const color = (overlay.styles as any)?.line?.color || "#7c3aed";
    const figs: any[] = [];
    coordinates.forEach((c, idx) => {
      const val = Number(overlay.points?.[idx]?.value);
      if (Number.isFinite(val)) {
        const b = buildYAxisPriceBadge({ y: c.y, price: val, color, symbol: ext.symbol, chart, bounding, yAxis });
        if (b) figs.push(b);
      }
    });
    return figs;
  }

  function buildLiveLineAxisXFigures(params: { chart: any; coordinates: any[]; bounding: any; overlay: any }) {
    const { chart, coordinates, bounding, overlay } = params;
    const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
      isHovered?: boolean;
    };
    const isDrawing = typeof overlay.currentStep === "number" && typeof overlay.totalStep === "number" && overlay.currentStep < overlay.totalStep;
    if (!isDrawing && !ext.isHovered) return [];
    const color = (overlay.styles as any)?.line?.color || "#7c3aed";
    const figs: any[] = [];
    coordinates.forEach((c, idx) => {
      const ts = Number(overlay.points?.[idx]?.timestamp);
      if (Number.isFinite(ts) && ts > 0) {
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) figs.push(b);
      }
    });
    return figs;
  }

  kc.registerOverlay({
    name: "mxArrowSegment",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        arrowHead?: "none" | "end" | "both";
        showStats?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size, style, dashedValue } },
        ...buildArrowHeadFigures(p1, p2, ext.arrowHead, color, size),
        buildLineMidHandle(p1, p2, color, Boolean(ext.isSelected || ext.isHovered)),
      ];
      if (ext.showStats) {
        const stats = computeTrendlineStats({
          p1Px: p1,
          p2Px: p2,
          v1: Number(overlay.points?.[0]?.value ?? 0),
          v2: Number(overlay.points?.[1]?.value ?? 0),
          ts1: Number(overlay.points?.[0]?.timestamp ?? 0),
          ts2: Number(overlay.points?.[1]?.timestamp ?? 0),
          dataIndex1: overlay.points?.[0]?.dataIndex,
          dataIndex2: overlay.points?.[1]?.dataIndex,
          chart,
          symbol: ext.symbol,
        });
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: (p1.x + p2.x) / 2,
            y: (p1.y + p2.y) / 2 - 14,
            text: stats.badgeText,
            align: "center",
          },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: buildLiveLineAxisYFigures,
    createXAxisFigures: buildLiveLineAxisXFigures,
  });

  kc.registerOverlay({
    name: "mxRayArrow2pt",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        arrowHead?: "none" | "end" | "both";
        showStats?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const len = Math.max(1e-6, Math.hypot(dx, dy));
      const scale = Math.max(bounding.width, bounding.height) * 2;
      const leftPt = { x: p1.x - (dx / len) * scale, y: p1.y - (dy / len) * scale };
      const rightPt = { x: p2.x + (dx / len) * scale, y: p2.y + (dy / len) * scale };
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [leftPt, rightPt] }, styles: { color, size, style, dashedValue } },
        ...buildArrowHeadFigures(p1, p2, ext.arrowHead, color, size),
        buildLineMidHandle(p1, p2, color, Boolean(ext.isSelected || ext.isHovered)),
      ];
      if (ext.showStats) {
        const stats = computeTrendlineStats({
          p1Px: p1,
          p2Px: p2,
          v1: Number(overlay.points?.[0]?.value ?? 0),
          v2: Number(overlay.points?.[1]?.value ?? 0),
          ts1: Number(overlay.points?.[0]?.timestamp ?? 0),
          ts2: Number(overlay.points?.[1]?.timestamp ?? 0),
          dataIndex1: overlay.points?.[0]?.dataIndex,
          dataIndex2: overlay.points?.[1]?.dataIndex,
          chart,
          symbol: ext.symbol,
        });
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 - 14, text: stats.badgeText, align: "center" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: buildLiveLineAxisYFigures,
    createXAxisFigures: buildLiveLineAxisXFigures,
  });

  kc.registerOverlay({
    name: "mxRayArrow1pt",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const [p1] = coordinates;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        axis?: "horizontal" | "vertical";
        arrowHead?: "none" | "end" | "both";
        label?: string;
        symbol?: string;
        textAlign?: "start" | "center" | "end";
        textVAlign?: "top" | "middle" | "bottom";
        fontSize?: number;
      };
      const isVert = ext.axis === "vertical";
      const endPt = isVert ? { x: p1.x, y: 0 } : { x: bounding.width, y: p1.y };
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [p1, endPt] }, styles: { color, size, style, dashedValue } },
        ...buildArrowHeadFigures(p1, endPt, ext.arrowHead, color, size),
      ];
      const label = (ext.label || "").trim();
      if (label) {
        if (isVert) {
          const yPos = ext.textVAlign === "middle" ? p1.y / 2 : ext.textVAlign === "bottom" ? Math.max(20, p1.y - 16) : 22;
          figs.push({
            type: "text",
            ignoreEvent: true,
            attrs: { x: p1.x + 6, y: yPos, text: label, align: "left", baseline: "middle" },
            styles: {
              style: "fill",
              color: getContrastTextColor(color),
              size: ext.fontSize ?? 11,
              weight: "bold",
              backgroundColor: color,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 4,
            },
          });
        } else {
          const align = ext.textAlign === "center" ? "center" : ext.textAlign === "end" ? "right" : "left";
          const spanW = Math.max(24, bounding.width - p1.x);
          const xPos = align === "center" ? p1.x + spanW / 2 : align === "right" ? Math.max(p1.x + 8, bounding.width - 12) : p1.x + 8;
          const yOff = ext.textVAlign === "middle" ? 0 : ext.textVAlign === "bottom" ? 13 : -12;
          const val = Number(overlay.points?.[0]?.value ?? 0);
          const priceSuffix = Number.isFinite(val) ? ` (${formatDrawingPrice(val, ext.symbol, chart?.getSymbol?.()?.pricePrecision)})` : "";
          figs.push({
            type: "text",
            ignoreEvent: true,
            attrs: { x: xPos, y: p1.y + yOff, text: `${label}${priceSuffix}`, align, baseline: "middle" },
            styles: {
              style: "fill",
              color: getContrastTextColor(color),
              size: ext.fontSize ?? 11,
              weight: "bold",
              backgroundColor: color,
              paddingLeft: 6,
              paddingRight: 6,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 4,
            },
          });
        }
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        axis?: "horizontal" | "vertical";
        symbol?: string;
      };
      if (ext.axis === "vertical" || !coordinates.length || !isYAxisBadgeEnabled(overlay)) return [];
      const val = Number(overlay.points?.[0]?.value);
      if (!Number.isFinite(val)) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const badge = buildYAxisPriceBadge({ y: coordinates[0].y, price: val, color, symbol: ext.symbol, chart, bounding, yAxis });
      return badge ? [badge] : [];
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        axis?: "horizontal" | "vertical";
      };
      if (ext.axis !== "vertical" || !coordinates.length) return [];
      const ts = Number(overlay.points?.[0]?.timestamp);
      if (!Number.isFinite(ts) || ts <= 0) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const badge = buildXAxisDateBadge({ x: coordinates[0].x, timestamp: ts, color, chart, bounding });
      return badge ? [badge] : [];
    },
  });

  kc.registerOverlay({
    name: "priceRange",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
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
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { label?: string; symbol?: string }) : {};
      const customLabel = (typeof overlay.extendData === "string" ? overlay.extendData : extObj.label || "").trim();
      const { bars, vol, dur } = summarizeRangeFromChart(
        chart,
        Number(overlay.points[0]?.timestamp ?? 0),
        Number(overlay.points[1]?.timestamp ?? 0)
      );
      const diffStr = `${diff >= 0 ? "+" : "-"}${formatDrawingPrice(Math.abs(diff), extObj.symbol, chart?.getSymbol?.()?.pricePrecision)}`;
      const summary = `${diffStr} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)${bars > 0 ? ` · ${bars} bars (${dur}) · Vol ${formatCompactVol(vol)}` : ""}`;
      const isLight =
        typeof document !== "undefined" &&
        document.documentElement.getAttribute("data-theme") === "light";
      const badgeBg = isLight ? "rgba(255,255,255,0.92)" : "rgba(19,19,21,0.85)";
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
            backgroundColor: badgeBg,
          },
        },
      ];
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const v1 = Number(overlay.points?.[0]?.value ?? 0);
      const v2 = Number(overlay.points?.[1]?.value ?? 0);
      const lineCol = (overlay.styles as any)?.line?.color;
      const color = lineCol && lineCol !== "#7c3aed" ? lineCol : v2 >= v1 ? "#22c55e" : "#ef4444";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const out: any[] = [];
      const b1 = buildYAxisPriceBadge({ y: coordinates[0].y, price: v1, color, symbol: extObj.symbol, chart, bounding, yAxis });
      const b2 = buildYAxisPriceBadge({ y: coordinates[1].y, price: v2, color, symbol: extObj.symbol, chart, bounding, yAxis });
      if (b1) out.push(b1);
      if (b2) out.push(b2);
      return out;
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const out: any[] = [];
      coordinates.slice(0, 2).forEach((c, idx) => {
        const ts = Number(overlay.points?.[idx]?.timestamp ?? 0);
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) out.push(b);
      });
      return out;
    },
  });

  kc.registerOverlay({
    name: "longShortPosition",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2, p3] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const width = Math.max(48, Math.abs(p2.x - p1.x));
      const entryPrice = Number(overlay.points?.[0]?.value ?? 0);
      const targetPrice = Number(overlay.points?.[1]?.value ?? 0);
      const isLong = targetPrice >= entryPrice;
      const entryY = p1.y;
      const targetY = p2.y;
      const riskHeight = Math.max(16, Math.abs(targetY - entryY) * 0.5);
      const stopY = p3 ? p3.y : isLong ? entryY + riskHeight : entryY - riskHeight;
      const stopPrice =
        overlay.points?.[2]?.value !== undefined && Number.isFinite(Number(overlay.points[2].value))
          ? Number(overlay.points[2].value)
          : isLong
            ? entryPrice - Math.abs(targetPrice - entryPrice) * 0.5
            : entryPrice + Math.abs(targetPrice - entryPrice) * 0.5;
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const borderSize = lineStyle?.size || 1;
      const borderStyle = lineStyle?.style === "dashed" ? "dashed" : "solid";
      const extObj =
        typeof overlay.extendData === "object" && overlay.extendData !== null
          ? (overlay.extendData as { label?: string; riskPct?: number; accountBalance?: number; symbol?: string })
          : { label: typeof overlay.extendData === "string" ? overlay.extendData : "" };
      const sizing = computePositionSizing({
        entry: entryPrice,
        tp: targetPrice,
        sl: stopPrice,
        accountBalance: extObj.accountBalance ?? 10000,
        riskPct: extObj.riskPct ?? 1,
        side: isLong ? "long" : "short",
      });
      const customLabel = (extObj.label || "").trim();
      const qtyStr = sizing.qty > 0 ? ` · Qty ${sizing.qty >= 100 ? sizing.qty.toFixed(1) : sizing.qty.toFixed(4)}` : "";
      const tagText = `${isLong ? "LONG" : "SHORT"} 1:${sizing.rr.toFixed(2)} (${extObj.riskPct ?? 1}%)${qtyStr}`;
      const tpBadge = `TP +${sizing.tpPct.toFixed(2)}%`;
      const slBadge = `SL -${sizing.slPct.toFixed(2)}%`;
      return [
        {
          type: "rect",
          attrs: {
            x,
            y: Math.min(entryY, targetY),
            width,
            height: Math.max(4, Math.abs(targetY - entryY)),
          },
          styles: {
            style: "stroke_fill",
            color: "rgba(34, 197, 94, 0.16)",
            borderColor: "#22c55e",
            borderSize,
            borderStyle,
          },
        },
        {
          type: "rect",
          attrs: {
            x,
            y: Math.min(entryY, stopY),
            width,
            height: Math.max(4, Math.abs(stopY - entryY)),
          },
          styles: {
            style: "stroke_fill",
            color: "rgba(239, 68, 68, 0.16)",
            borderColor: "#ef4444",
            borderSize,
            borderStyle,
          },
        },
        {
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x, y: entryY }, { x: x + width, y: entryY }] },
          styles: { color: "#0891b2", size: Math.max(1.5, borderSize) },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: x + 6,
            y: entryY - 11,
            text: customLabel ? `${customLabel} · ${tagText}` : tagText,
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "#0891b2",
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x + width - 6, y: isLong ? targetY + 11 : targetY - 11, text: tpBadge, align: "right", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "#16a34a",
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x + width - 6, y: isLong ? stopY - 11 : stopY + 11, text: slBadge, align: "right", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "#dc2626",
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        },
      ];
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const [p1, p2, p3] = coordinates;
      const entry = Number(overlay.points?.[0]?.value);
      const tp = Number(overlay.points?.[1]?.value);
      const isLong = tp >= entry;
      const riskHeight = Math.max(16, Math.abs(p2.y - p1.y) * 0.5);
      const stopY = p3 ? p3.y : isLong ? p1.y + riskHeight : p1.y - riskHeight;
      const sl =
        overlay.points?.[2]?.value !== undefined && Number.isFinite(Number(overlay.points[2].value))
          ? Number(overlay.points[2].value)
          : isLong
            ? entry - Math.abs(tp - entry) * 0.5
            : entry + Math.abs(tp - entry) * 0.5;
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const out: any[] = [];
      const bTp = buildYAxisPriceBadge({ y: p2.y, price: tp, color: "#16a34a", symbol: extObj.symbol, chart, bounding, yAxis, prefix: "TP" });
      const bEnt = buildYAxisPriceBadge({ y: p1.y, price: entry, color: "#0891b2", symbol: extObj.symbol, chart, bounding, yAxis, prefix: "ENTRY" });
      const bSl = buildYAxisPriceBadge({ y: stopY, price: sl, color: "#dc2626", symbol: extObj.symbol, chart, bounding, yAxis, prefix: "SL" });
      if (bTp) out.push(bTp);
      if (bEnt) out.push(bEnt);
      if (bSl) out.push(bSl);
      return out;
    },
  });

  kc.registerOverlay({
    name: "rectZone",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] }; rect?: { color?: string } } | undefined)?.line;
      const rectStyle = (overlay.styles as { rect?: { color?: string } } | undefined)?.rect;
      const color = lineStyle?.color || "#7c3aed";
      const borderSize = lineStyle?.size || 1;
      const borderStyle = lsToBorder(lineStyle?.style);
      const extObj =
        typeof overlay.extendData === "object" && overlay.extendData !== null
          ? (overlay.extendData as {
              label?: string;
              extendLeft?: boolean;
              extendRight?: boolean;
              textAlign?: "start" | "center" | "end";
              textVAlign?: "top" | "middle" | "bottom";
              fontSize?: number;
              showMidline?: boolean;
              showStats?: boolean;
              symbol?: string;
              isSelected?: boolean;
              isHovered?: boolean;
            })
          : { label: typeof overlay.extendData === "string" ? overlay.extendData : "" };
      const rawX1 = Math.min(p1.x, p2.x);
      const rawX2 = Math.max(p1.x, p2.x);
      const x = extObj.extendLeft ? 0 : rawX1;
      const rightEdge = extObj.extendRight ? bounding.width : rawX2;
      const width = Math.max(2, rightEdge - x);
      const y = Math.min(p1.y, p2.y);
      const height = Math.max(2, Math.abs(p2.y - p1.y));
      const figures: any[] = [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: {
            style: "stroke_fill",
            color: rectStyle?.color || `${color}24`,
            borderColor: color,
            borderSize,
            borderStyle,
          },
        },
      ];
      if (extObj.showMidline) {
        const midY = y + height / 2;
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x, y: midY }, { x: x + width, y: midY }] },
          styles: { color, size: 1, style: "dashed", dashedValue: [5, 4] },
        });
      }
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const showRangeTag = Boolean(extObj.showStats || extObj.isSelected || extObj.isHovered);
      const customLabel = (extObj.label || "").trim();
      const rangeStr = showRangeTag && v0 > 0 && v1 > 0
        ? `Δ ${formatDrawingPrice(Math.abs(v1 - v0), extObj.symbol, chart?.getSymbol?.()?.pricePrecision)} (${(((Math.abs(v1 - v0)) / Math.min(v0, v1)) * 100).toFixed(2)}%)`
        : "";
      const textOut = customLabel && rangeStr ? `${customLabel} · ${rangeStr}` : customLabel || rangeStr;
      if (textOut) {
        const labelX =
          extObj.textAlign === "center"
            ? x + width / 2
            : extObj.textAlign === "end"
            ? x + width - 6
            : x + 6;
        const labelY =
          extObj.textVAlign === "middle"
            ? y + height / 2
            : extObj.textVAlign === "bottom"
            ? y + height - 10
            : y + 10;
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: labelX,
            y: labelY,
            text: textOut,
            align: extObj.textAlign === "center" ? "center" : extObj.textAlign === "end" ? "right" : "left",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: extObj.fontSize ?? 11,
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        });
      }
      return figures;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const v0 = Number(overlay.points?.[0]?.value);
      const v1 = Number(overlay.points?.[1]?.value);
      if (!Number.isFinite(v0) || !Number.isFinite(v1)) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const out: any[] = [];
      const b0 = buildYAxisPriceBadge({ y: coordinates[0].y, price: v0, color, symbol: extObj.symbol, chart, bounding, yAxis });
      const b1 = buildYAxisPriceBadge({ y: coordinates[1].y, price: v1, color, symbol: extObj.symbol, chart, bounding, yAxis });
      if (b0) out.push(b0);
      if (b1 && Math.abs(coordinates[1].y - coordinates[0].y) > 4) out.push(b1);
      return out;
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { isSelected?: boolean; isHovered?: boolean }) : {};
      const isDrawing = typeof overlay.currentStep === "number" && typeof overlay.totalStep === "number" && overlay.currentStep < overlay.totalStep;
      if (coordinates.length < 2 || (!isDrawing && !extObj.isSelected && !extObj.isHovered)) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const out: any[] = [];
      coordinates.slice(0, 2).forEach((c, idx) => {
        const ts = Number(overlay.points?.[idx]?.timestamp ?? 0);
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) out.push(b);
      });
      return out;
    },
  });

  function lsToBorder(s?: string): "dashed" | "solid" {
    return s === "dashed" ? "dashed" : "solid";
  }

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
        const n = `${idx}`;
        const tag = isSuper ? `[((${n}))]` : isMicro ? `${n}` : `(${n})`;
        const prevY = idx > 0 ? coordinates[idx - 1].y : coordinates[idx + 1]?.y ?? c.y;
        const nextY = idx + 1 < coordinates.length ? coordinates[idx + 1].y : c.y;
        const isPeak = c.y <= prevY && c.y <= nextY;
        figures.push({
          type: "text",
          attrs: { x: c.x, y: isPeak ? c.y - 16 : c.y + 8, text: tag, align: "center" },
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
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#3b82f6";
      const size = ls?.size || 2;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData !== null ? (overlay.extendData as { label?: string; degree?: string }) : {};
      const customLabel = (extObj.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      const degree = extObj.degree || "";
      const isMicro = degree.includes("Micro") || degree.includes("Minuette") || degree.includes("Subminuette") || degree.includes("Miniscule");
      const isSuper = degree.includes("Grand") || degree.includes("Super") || degree.includes("Millennium");
      const rawLabels = ["0", "A", "B", "C"];
      const figures: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size, style, dashedValue: [6, 4] } }];
      coordinates.forEach((c, idx) => {
        const sym = rawLabels[idx] ?? `${idx}`;
        const tag = isSuper ? `[((${sym}))]` : isMicro ? sym.toLowerCase() : `(${sym})`;
        const prevY = idx > 0 ? coordinates[idx - 1].y : coordinates[idx + 1]?.y ?? c.y;
        const nextY = idx + 1 < coordinates.length ? coordinates[idx + 1].y : c.y;
        const isPeak = c.y <= prevY && c.y <= nextY;
        figures.push({
          type: "text",
          attrs: { x: c.x, y: isPeak ? c.y - 16 : c.y + 8, text: tag, align: "center" },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      if (customLabel && coordinates[0]) {
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: coordinates[0].x + 14, y: coordinates[0].y - 12, text: customLabel },
          styles: { style: "fill", color: "#fff", size: 10, backgroundColor: color, paddingLeft: 4, paddingRight: 4, borderRadius: 3 },
        });
      }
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
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#a855f7";
      const size = ls?.size || 2;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData !== null ? (overlay.extendData as { label?: string; degree?: string }) : {};
      const customLabel = (extObj.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      const degree = extObj.degree || "";
      const isMicro = degree.includes("Micro") || degree.includes("Minuette") || degree.includes("Subminuette") || degree.includes("Miniscule");
      const isSuper = degree.includes("Grand") || degree.includes("Super") || degree.includes("Millennium");
      const rawLabels = ["0", "W", "X", "Y", "Z"];
      const figures: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size, style, dashedValue: [6, 4] } }];
      coordinates.forEach((c, idx) => {
        const sym = rawLabels[idx] ?? "";
        const tag = sym ? (isSuper ? `[((${sym}))]` : isMicro ? sym.toLowerCase() : `(${sym})`) : "";
        const prevY = idx > 0 ? coordinates[idx - 1].y : coordinates[idx + 1]?.y ?? c.y;
        const nextY = idx + 1 < coordinates.length ? coordinates[idx + 1].y : c.y;
        const isPeak = c.y <= prevY && c.y <= nextY;
        figures.push({
          type: "text",
          attrs: { x: c.x, y: isPeak ? c.y - 16 : c.y + 8, text: tag, align: "center" },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      if (customLabel && coordinates[0]) {
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: coordinates[0].x + 14, y: coordinates[0].y - 12, text: customLabel },
          styles: { style: "fill", color: "#fff", size: 10, backgroundColor: color, paddingLeft: 4, paddingRight: 4, borderRadius: 3 },
        });
      }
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
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#ec4899";
      const size = ls?.size || 2;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const labels = ["X", "A", "B", "C", "D"];
      const figures: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size, style, dashedValue: [6, 4] } }];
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
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#3b82f6";
      const size = ls?.size || 1.5;
      return [
        {
          type: "circle",
          attrs: { x: c1.x, y: c1.y, r },
          styles: { style: "stroke_fill", color: `${color}22`, borderColor: color, borderSize: size, borderStyle: ls?.style === "dashed" ? "dashed" : "solid" },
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
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#f59e0b";
      const size = ls?.size || 1.5;
      const borderStyle = ls?.style === "dashed" ? "dashed" : "solid";
      if (coordinates.length === 2) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size, style: borderStyle } }];
      }
      return [
        {
          type: "polygon",
          attrs: { coordinates },
          styles: { style: "stroke_fill", color: `${color}24`, borderColor: color, borderSize: size, borderStyle },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxCrossLine",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const p = coordinates[0];
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#94a3b8";
      const size = ls?.size || 1.2;
      const style = ls?.style === "solid" ? "solid" : "dashed";
      const dashedValue = ls?.dashedValue ?? [5, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        label?: string;
        symbol?: string;
        fontSize?: number;
      };
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [{ x: 0, y: p.y }, { x: bounding.width, y: p.y }] }, styles: { color, size, style, dashedValue } },
        { type: "line", attrs: { coordinates: [{ x: p.x, y: 0 }, { x: p.x, y: bounding.height }] }, styles: { color, size, style, dashedValue } },
      ];
      const label = (ext.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      if (label) {
        const val = Number(overlay.points?.[0]?.value ?? 0);
        const priceSuffix = Number.isFinite(val) ? ` (${formatDrawingPrice(val, ext.symbol, chart?.getSymbol?.()?.pricePrecision)})` : "";
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: p.x + 8, y: p.y - 12, text: `${label}${priceSuffix}`, align: "left", baseline: "middle" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: ext.fontSize ?? 11,
            weight: "bold",
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (!coordinates.length || !isYAxisBadgeEnabled(overlay)) return [];
      const val = Number(overlay.points?.[0]?.value);
      if (!Number.isFinite(val)) return [];
      const color = (overlay.styles as any)?.line?.color || "#94a3b8";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const badge = buildYAxisPriceBadge({ y: coordinates[0].y, price: val, color, symbol: ext.symbol, chart, bounding, yAxis });
      return badge ? [badge] : [];
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (!coordinates.length) return [];
      const ts = Number(overlay.points?.[0]?.timestamp);
      if (!Number.isFinite(ts) || ts <= 0) return [];
      const color = (overlay.styles as any)?.line?.color || "#94a3b8";
      const badge = buildXAxisDateBadge({ x: coordinates[0].x, timestamp: ts, color, chart, bounding });
      return badge ? [badge] : [];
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
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      if (coordinates.length < 3) return [{ type: "line", attrs: { coordinates }, styles: { color: "#f59e0b", size: 1.5, style: "dashed" } }];
      const [p0, p1, p2] = coordinates;
      const ext = (overlay.extendData ?? {}) as {
        fibLevels?: Array<{ level: number; color?: string; dashed?: boolean; side?: "left" | "right" }>;
        fibReverse?: boolean;
        fibLogScale?: boolean;
        extendLeft?: boolean;
        extendRight?: boolean;
        symbol?: string;
      };
      const baseColor = (overlay.styles as any)?.line?.color || "#f59e0b";
      const levels =
        Array.isArray(ext.fibLevels) && ext.fibLevels.length > 0
          ? ext.fibLevels
          : [0, 0.382, 0.618, 1.0, 1.272, 1.618, 2.618].map((level) => ({
              level,
              color: baseColor,
              dashed: false,
              side: "left" as const,
            }));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const v2 = Number(overlay.points?.[2]?.value ?? 0);
      const logScale = isChartLogScale(chart, yAxis, overlay);
      const levelPrices = computeFibLevelPrices(
        v0,
        v1,
        levels.map((l) => l.level),
        { reverse: ext.fibReverse, logScale, isExtension: true, p2Value: v2 }
      );
      const minX = ext.extendLeft ? 0 : p2.x;
      const maxX = bounding.width;
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [p0, p1, p2] }, styles: { color: baseColor, size: 1, style: "dashed" } },
      ];
      const yRows = levelPrices.map((lp, idx) => {
        const y = yAxis && Number.isFinite(lp.price) ? yAxis.convertToPixel(lp.price) : p2.y + (p1.y - p0.y) * lp.ratio;
        return { y, price: lp.price, cfg: levels[idx] };
      });
      // Shaded bands between consecutive levels
      for (let i = 0; i < yRows.length - 1; i++) {
        const a = yRows[i];
        const b = yRows[i + 1];
        const bandCol = b.cfg.color || baseColor;
        figs.push({
          type: "rect",
          ignoreEvent: true,
          attrs: { x: minX, y: Math.min(a.y, b.y), width: Math.max(4, maxX - minX), height: Math.max(1, Math.abs(b.y - a.y)) },
          styles: { style: "fill", color: `${bandCol}${i % 2 === 0 ? "12" : "08"}` },
        });
      }
      const precision = chart?.getSymbol?.()?.pricePrecision;
      yRows.forEach(({ y, price, cfg }) => {
        const c = cfg.color || baseColor;
        const textRight = cfg.side === "right";
        const priceTxt = formatDrawingPrice(price, ext.symbol, precision);
        figs.push({
          type: "line",
          attrs: { coordinates: [{ x: minX, y }, { x: maxX, y }] },
          styles: {
            color: c,
            size: 1,
            style: cfg.dashed ? "dashed" : "solid",
            dashedValue: [5, 3],
          },
        });
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: textRight ? Math.max(minX + 8, maxX - 12) : minX + 6,
            y: y - 4,
            text: `${cfg.level.toFixed(3)} (${priceTxt})`,
            align: textRight ? "right" : "left",
          },
          styles: {
            style: "fill",
            color: c,
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "transparent",
          },
        });
      });
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 3 || !isYAxisBadgeEnabled(overlay) || !yAxis) return [];
      const ext = (overlay.extendData ?? {}) as {
        fibLevels?: Array<{ level: number; color?: string }>;
        fibReverse?: boolean;
        symbol?: string;
      };
      const baseColor = (overlay.styles as any)?.line?.color || "#f59e0b";
      const levels = Array.isArray(ext.fibLevels) && ext.fibLevels.length > 0
        ? ext.fibLevels
        : [0, 0.618, 1.0, 1.618].map((level) => ({ level, color: baseColor }));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const v2 = Number(overlay.points?.[2]?.value ?? 0);
      const levelPrices = computeFibLevelPrices(v0, v1, levels.map((l) => l.level), {
        reverse: ext.fibReverse,
        logScale: isChartLogScale(chart, yAxis, overlay),
        isExtension: true,
        p2Value: v2,
      });
      const out: any[] = [];
      let lastY = -999;
      levelPrices.forEach((lp, idx) => {
        const y = yAxis.convertToPixel(lp.price);
        if (Math.abs(y - lastY) < 16) return;
        lastY = y;
        const b = buildYAxisPriceBadge({
          y,
          price: lp.price,
          color: levels[idx]?.color || baseColor,
          symbol: ext.symbol,
          chart,
          bounding,
          yAxis,
        });
        if (b) out.push(b);
      });
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxCustomFib",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [p0, p1] = coordinates;
      const ext = (overlay.extendData ?? {}) as {
        fibLevels?: Array<{ level: number; color?: string; dashed?: boolean; side?: "left" | "right" }>;
        fibReverse?: boolean;
        fibLogScale?: boolean;
        extendLeft?: boolean;
        extendRight?: boolean;
        symbol?: string;
      };
      const baseColor = (overlay.styles as any)?.line?.color || "#7c3aed";
      const levels =
        Array.isArray(ext.fibLevels) && ext.fibLevels.length > 0
          ? ext.fibLevels
          : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0].map((level) => ({
              level,
              color: baseColor,
              dashed: false,
              side: "left" as const,
            }));
      const minX = ext.extendLeft ? 0 : Math.min(p0.x, p1.x);
      const maxX = ext.extendRight ? bounding.width : Math.max(minX + 64, Math.min(bounding.width, Math.max(p0.x, p1.x)));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const logScale = isChartLogScale(chart, yAxis, overlay);
      const levelPrices = computeFibLevelPrices(
        v0,
        v1,
        levels.map((l) => l.level),
        { reverse: ext.fibReverse, logScale }
      );
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [p0, p1] }, styles: { color: baseColor, size: 1, style: "dashed" } },
      ];
      const yRows = levelPrices.map((lp, idx) => {
        const y = yAxis && Number.isFinite(lp.price) ? yAxis.convertToPixel(lp.price) : p1.y + (p0.y - p1.y) * lp.ratio;
        return { y, price: lp.price, cfg: levels[idx] };
      });
      for (let i = 0; i < yRows.length - 1; i++) {
        const a = yRows[i];
        const b = yRows[i + 1];
        const bandCol = b.cfg.color || baseColor;
        figs.push({
          type: "rect",
          ignoreEvent: true,
          attrs: { x: minX, y: Math.min(a.y, b.y), width: Math.max(4, maxX - minX), height: Math.max(1, Math.abs(b.y - a.y)) },
          styles: { style: "fill", color: `${bandCol}${i % 2 === 0 ? "12" : "08"}` },
        });
      }
      const precision = chart?.getSymbol?.()?.pricePrecision;
      yRows.forEach(({ y, price, cfg }) => {
        const c = cfg.color || baseColor;
        const textRight = cfg.side === "right";
        const priceTxt = formatDrawingPrice(price, ext.symbol, precision);
        figs.push({
          type: "line",
          attrs: { coordinates: [{ x: minX, y }, { x: maxX, y }] },
          styles: {
            color: c,
            size: 1,
            style: cfg.dashed ? "dashed" : "solid",
            dashedValue: [4, 4],
          },
        });
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: textRight ? maxX - 6 : minX + 6,
            y: y - 4,
            text: `${cfg.level} (${priceTxt})`,
            align: textRight ? "right" : "left",
          },
          styles: {
            style: "fill",
            color: c,
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "transparent",
          },
        });
      });
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay) || !yAxis) return [];
      const ext = (overlay.extendData ?? {}) as {
        fibLevels?: Array<{ level: number; color?: string }>;
        fibReverse?: boolean;
        symbol?: string;
      };
      const baseColor = (overlay.styles as any)?.line?.color || "#7c3aed";
      const levels = Array.isArray(ext.fibLevels) && ext.fibLevels.length > 0
        ? ext.fibLevels
        : [0, 0.382, 0.5, 0.618, 0.786, 1.0].map((level) => ({ level, color: baseColor }));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const levelPrices = computeFibLevelPrices(v0, v1, levels.map((l) => l.level), {
        reverse: ext.fibReverse,
        logScale: isChartLogScale(chart, yAxis, overlay),
      });
      const out: any[] = [];
      let lastY = -999;
      levelPrices.forEach((lp, idx) => {
        const y = yAxis.convertToPixel(lp.price);
        if (Math.abs(y - lastY) < 16) return;
        lastY = y;
        const b = buildYAxisPriceBadge({
          y,
          price: lp.price,
          color: levels[idx]?.color || baseColor,
          symbol: ext.symbol,
          chart,
          bounding,
          yAxis,
        });
        if (b) out.push(b);
      });
      return out;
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
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const w = Math.max(4, Math.abs(p2.x - p1.x));
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const t1 = Number(overlay.points[0]?.timestamp ?? 0);
      const t2 = Number(overlay.points[1]?.timestamp ?? 0);
      const { bars, vol, dur } = summarizeRangeFromChart(chart, t1, t2);
      const label = bars > 0 ? `${bars} bars · ${dur} · Vol ${formatCompactVol(vol)}` : dur;
      return [
        { type: "rect", attrs: { x, y: 0, width: w, height: bounding.height }, styles: { style: "stroke_fill", color: `${color}18`, borderColor: color, borderSize: 1 } },
        { type: "text", attrs: { x: x + w / 2, y: 24, text: label, align: "center" }, styles: { style: "fill", color: getContrastTextColor(color), size: 11, backgroundColor: color, paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 } },
      ];
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const out: any[] = [];
      coordinates.slice(0, 2).forEach((c, idx) => {
        const ts = Number(overlay.points?.[idx]?.timestamp ?? 0);
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) out.push(b);
      });
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxDatePriceRange",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.max(2, Math.abs(p2.x - p1.x));
      const h = Math.max(2, Math.abs(p2.y - p1.y));
      const v1 = Number(overlay.points[0]?.value ?? 0);
      const v2 = Number(overlay.points[1]?.value ?? 0);
      const diff = v2 - v1;
      const pct = v1 !== 0 ? (diff / Math.abs(v1)) * 100 : 0;
      const customColor = (overlay.styles as any)?.line?.color;
      const color = customColor && customColor !== "#7c3aed" ? customColor : diff >= 0 ? "#22c55e" : "#ef4444";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const { bars, vol, dur } = summarizeRangeFromChart(
        chart,
        Number(overlay.points[0]?.timestamp ?? 0),
        Number(overlay.points[1]?.timestamp ?? 0)
      );
      const midX = x + w / 2;
      const labelY = diff >= 0 ? y - 14 : y + h + 18;
      const tag = `${diff >= 0 ? "+" : "-"}${formatDrawingPrice(Math.abs(diff), extObj.symbol, chart?.getSymbol?.()?.pricePrecision)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%) | ${bars}b · ${dur} · Vol ${formatCompactVol(vol)}`;
      return [
        { type: "rect", attrs: { x, y, width: w, height: h }, styles: { style: "stroke_fill", color: `${color}1f`, borderColor: color, borderSize: 1 } },
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size: 1.3, style: "dashed" } },
        ...buildArrowHeadFigures(p1, p2, "end", color, 1.3),
        { type: "text", attrs: { x: midX, y: labelY, text: tag, align: "center" }, styles: { style: "fill", color: getContrastTextColor(color), size: 11, backgroundColor: color, paddingLeft: 6, paddingRight: 6, paddingTop: 3, paddingBottom: 3, borderRadius: 4 } },
      ];
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const v1 = Number(overlay.points?.[0]?.value ?? 0);
      const v2 = Number(overlay.points?.[1]?.value ?? 0);
      const customColor = (overlay.styles as any)?.line?.color;
      const color = customColor && customColor !== "#7c3aed" ? customColor : v2 >= v1 ? "#22c55e" : "#ef4444";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const out: any[] = [];
      const b1 = buildYAxisPriceBadge({ y: coordinates[0].y, price: v1, color, symbol: extObj.symbol, chart, bounding, yAxis });
      const b2 = buildYAxisPriceBadge({ y: coordinates[1].y, price: v2, color, symbol: extObj.symbol, chart, bounding, yAxis });
      if (b1) out.push(b1);
      if (b2) out.push(b2);
      return out;
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const v1 = Number(overlay.points?.[0]?.value ?? 0);
      const v2 = Number(overlay.points?.[1]?.value ?? 0);
      const customColor = (overlay.styles as any)?.line?.color;
      const color = customColor && customColor !== "#7c3aed" ? customColor : v2 >= v1 ? "#22c55e" : "#ef4444";
      const out: any[] = [];
      coordinates.slice(0, 2).forEach((c, idx) => {
        const ts = Number(overlay.points?.[idx]?.timestamp ?? 0);
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) out.push(b);
      });
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxBarsPattern",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.max(12, Math.abs(p2.x - p1.x));
      const h = Math.max(12, Math.abs(p2.y - p1.y));
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const borderSize = ls?.size || 1;
      const borderStyle = ls?.style === "dashed" ? "dashed" : "solid";
      const v1 = overlay.points[0]?.value ?? 0;
      const v2 = overlay.points[1]?.value ?? 0;
      const pct = v1 > 0 ? ((v2 - v1) / v1) * 100 : 0;
      const dirColor = pct >= 0 ? "#22c55e" : "#ef4444";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        bars?: Array<{ openTime: number; open: number; high: number; low: number; close: number }>;
      };
      const chartBars = (ext.bars && ext.bars.length ? ext.bars : (chart?.getDataList?.() ?? [])) as Array<{
        openTime?: number;
        timestamp?: number;
        open: number;
        high: number;
        low: number;
        close: number;
      }>;
      const tLo = Math.min(Number(overlay.points[0]?.timestamp ?? 0), Number(overlay.points[1]?.timestamp ?? 0));
      const tHi = Math.max(Number(overlay.points[0]?.timestamp ?? 0), Number(overlay.points[1]?.timestamp ?? 0));
      const matched = chartBars.filter((b) => {
        const ts = b.openTime ?? b.timestamp ?? 0;
        return ts >= tLo && ts <= tHi;
      });
      const figs: any[] = [
        {
          type: "rect",
          attrs: { x, y, width: w, height: h },
          styles: { style: "stroke_fill", color: `${dirColor}14`, borderColor: color !== "#7c3aed" ? color : dirColor, borderSize, borderStyle },
        },
      ];
      if (matched.length >= 2) {
        const sliced = matched.slice(-60);
        const hi = Math.max(...sliced.map((b) => b.high));
        const lo = Math.min(...sliced.map((b) => b.low));
        const span = Math.max(1e-9, hi - lo);
        const slot = w / sliced.length;
        const candleW = Math.max(2, slot * 0.65);
        sliced.forEach((b, idx) => {
          const cx = x + slot * idx + slot * 0.5;
          const isUp = b.close >= b.open;
          const cCol = isUp ? "rgba(34, 197, 94, 0.78)" : "rgba(239, 68, 68, 0.78)";
          const yHigh = y + ((hi - b.high) / span) * h;
          const yLow = y + ((hi - b.low) / span) * h;
          const yOpen = y + ((hi - b.open) / span) * h;
          const yClose = y + ((hi - b.close) / span) * h;
          figs.push({ type: "line", ignoreEvent: true, attrs: { coordinates: [{ x: cx, y: yHigh }, { x: cx, y: yLow }] }, styles: { color: cCol, size: 1 } });
          figs.push({
            type: "rect",
            ignoreEvent: true,
            attrs: { x: cx - candleW / 2, y: Math.min(yOpen, yClose), width: candleW, height: Math.max(1.5, Math.abs(yClose - yOpen)) },
            styles: { style: "fill", color: cCol },
          });
        });
      } else {
        figs.push({
          type: "line",
          attrs: { coordinates: [p1, { x: p1.x + w * 0.35, y: p1.y + (p2.y - p1.y) * 0.45 }, { x: p1.x + w * 0.65, y: p1.y + (p2.y - p1.y) * 0.2 }, p2] },
          styles: { color: dirColor, size: Math.max(1.5, borderSize), style: borderStyle },
        });
      }
      figs.push({
        type: "text",
        attrs: { x: x + 6, y: y + 6, text: `Bars (${matched.length}) ${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%` },
        styles: { style: "fill", color: "#fff", size: 10, backgroundColor: dirColor, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 3 },
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxTextBadge",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const lineStyle = (overlay.styles as { line?: { color?: string } } | undefined)?.line;
      const color = lineStyle?.color || "#7c3aed";
      const raw = typeof overlay.extendData === "string" ? overlay.extendData : "";
      const text = raw.trim() || "Note";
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
    name: "mxCallout",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const p1 = coordinates[0];
      const p2 = coordinates[1] ?? { x: p1.x + 28, y: p1.y - 28 };
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const text =
        (typeof overlay.extendData === "string" && overlay.extendData.trim()) || "Callout";
      return [
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size: 1.5 } },
        { type: "circle", attrs: { x: p1.x, y: p1.y, r: 3 }, styles: { style: "fill", color } },
        {
          type: "text",
          attrs: { x: p2.x, y: p2.y - 8, text },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 3,
            paddingBottom: 3,
            borderRadius: 4,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxInfoLine",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#3b82f6";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        arrowHead?: "none" | "end" | "both";
        showStats?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size, style, dashedValue } },
        ...buildArrowHeadFigures(p1, p2, ext.arrowHead, color, size),
        buildLineMidHandle(p1, p2, color, Boolean(ext.isSelected || ext.isHovered)),
      ];
      if (ext.showStats !== false) {
        const stats = computeTrendlineStats({
          p1Px: p1,
          p2Px: p2,
          v1: Number(overlay.points?.[0]?.value ?? 0),
          v2: Number(overlay.points?.[1]?.value ?? 0),
          ts1: Number(overlay.points?.[0]?.timestamp ?? 0),
          ts2: Number(overlay.points?.[1]?.timestamp ?? 0),
          dataIndex1: overlay.points?.[0]?.dataIndex,
          dataIndex2: overlay.points?.[1]?.dataIndex,
          chart,
          symbol: ext.symbol,
        });
        const fullText = `${stats.startPriceText} → ${stats.endPriceText} · ${stats.badgeText}`;
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 - 14, text: fullText, align: "center" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: buildLiveLineAxisYFigures,
    createXAxisFigures: buildLiveLineAxisXFigures,
  });

  kc.registerOverlay({
    name: "mxParallelChannel",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] }; polygon?: { color?: string } } | undefined)?.line;
      const polyStyle = (overlay.styles as { polygon?: { color?: string } } | undefined)?.polygon;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      if (coordinates.length === 2) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size, style, dashedValue } }];
      }
      const [p0, p1, p2] = coordinates;
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        showMidline?: boolean;
        showStats?: boolean;
        extendLeft?: boolean;
        extendRight?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const slope = Math.abs(dx) > 1e-6 ? dy / dx : 0;
      const offsetY = p2.y - (p0.y + slope * (p2.x - p0.x));
      let sx0 = p0.x;
      let sy0 = p0.y;
      let sx1 = p1.x;
      let sy1 = p1.y;
      if (ext.extendLeft && Math.abs(dx) > 1e-6) {
        const leftX = p0.x <= p1.x ? 0 : bounding.width;
        if (p0.x <= p1.x) {
          sy0 = p0.y + slope * (leftX - p0.x);
          sx0 = leftX;
        } else {
          sy1 = p1.y + slope * (leftX - p1.x);
          sx1 = leftX;
        }
      }
      if (ext.extendRight && Math.abs(dx) > 1e-6) {
        const rightX = p0.x <= p1.x ? bounding.width : 0;
        if (p0.x <= p1.x) {
          sy1 = p1.y + slope * (rightX - p1.x);
          sx1 = rightX;
        } else {
          sy0 = p0.y + slope * (rightX - p0.x);
          sx0 = rightX;
        }
      }
      const topA = { x: sx0, y: sy0 };
      const topB = { x: sx1, y: sy1 };
      const botA = { x: sx0, y: sy0 + offsetY };
      const botB = { x: sx1, y: sy1 + offsetY };
      const midA = { x: sx0, y: sy0 + offsetY / 2 };
      const midB = { x: sx1, y: sy1 + offsetY / 2 };
      const figs: any[] = [
        {
          type: "polygon",
          attrs: { coordinates: [topA, topB, botB, botA] },
          styles: { style: "fill", color: polyStyle?.color || `${color}1f` },
        },
        { type: "line", attrs: { coordinates: [topA, topB] }, styles: { color, size, style, dashedValue } },
        { type: "line", attrs: { coordinates: [botA, botB] }, styles: { color, size, style, dashedValue } },
      ];
      if (ext.showMidline !== false) {
        figs.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [midA, midB] },
          styles: { color, size: 1, style: "dashed", dashedValue: [5, 4] },
        });
      }
      figs.push(buildLineMidHandle(p0, p1, color, Boolean(ext.isSelected || ext.isHovered)));
      if ((ext.showStats || ext.isSelected || ext.isHovered) && overlay.points?.length >= 3) {
        const v0 = Number(overlay.points[0]?.value ?? 0);
        const v1 = Number(overlay.points[1]?.value ?? 0);
        const v2 = Number(overlay.points[2]?.value ?? 0);
        const t0 = Number(overlay.points[0]?.timestamp ?? 0);
        const t1 = Number(overlay.points[1]?.timestamp ?? 0);
        const t2 = Number(overlay.points[2]?.timestamp ?? 0);
        const valSlope = t1 !== t0 ? (v1 - v0) / (t1 - t0) : 0;
        const projAtT2 = v0 + valSlope * (t2 - t0);
        const widthDiff = Math.abs(v2 - projAtT2);
        const widthPct = projAtT2 !== 0 ? (widthDiff / Math.abs(projAtT2)) * 100 : 0;
        const badgeTxt = `Width ${formatDrawingPrice(widthDiff, ext.symbol, chart?.getSymbol?.()?.pricePrecision)} (${widthPct.toFixed(2)}%)`;
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: (midA.x + midB.x) / 2, y: (midA.y + midB.y) / 2 - 12, text: badgeTxt, align: "center" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 3 || !isYAxisBadgeEnabled(overlay) || !yAxis) return [];
      const [p0, p1, p2] = coordinates;
      const dx = p1.x - p0.x;
      const slope = Math.abs(dx) > 1e-6 ? (p1.y - p0.y) / dx : 0;
      const offsetY = p2.y - (p0.y + slope * (p2.x - p0.x));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const v2 = Number(overlay.points?.[2]?.value ?? 0);
      const t0 = Number(overlay.points?.[0]?.timestamp ?? 0);
      const t1 = Number(overlay.points?.[1]?.timestamp ?? 0);
      const t2 = Number(overlay.points?.[2]?.timestamp ?? 0);
      const valSlope = t1 !== t0 ? (v1 - v0) / (t1 - t0) : 0;
      const valOffset = v2 - (v0 + valSlope * (t2 - t0));
      const endYTop = p1.y;
      const endYBot = p1.y + offsetY;
      const endValTop = v1;
      const endValBot = v1 + valOffset;
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const out: any[] = [];
      const b1 = buildYAxisPriceBadge({ y: endYTop, price: endValTop, color, symbol: ext.symbol, chart, bounding, yAxis });
      const b2 = buildYAxisPriceBadge({ y: endYBot, price: endValBot, color, symbol: ext.symbol, chart, bounding, yAxis });
      if (b1) out.push(b1);
      if (b2 && Math.abs(endYBot - endYTop) > 8) out.push(b2);
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxRegressionChannel",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ls = (overlay.styles as { line?: { color?: string; size?: number } } | undefined)?.line;
      const color = ls?.color || "#06b6d4";
      const pts = overlay.points ?? [];
      const ext = (overlay.extendData && typeof overlay.extendData === "object" ? overlay.extendData : {}) as {
        bars?: Array<{ time: number; close: number }>;
        showMidline?: boolean;
        showStats?: boolean;
        extendLeft?: boolean;
        extendRight?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const extBars = Array.isArray(ext.bars) ? ext.bars : [];

      let midStartY = p1.y;
      let midEndY = p2.y;
      let bandPx = Math.max(16, Math.abs(p2.y - p1.y) * 0.35);
      let widthVal = 0;
      let midEndPrice = Number(pts[1]?.value ?? 0);

      if (extBars.length >= 3 && pts.length >= 2) {
        const tA = Number(pts[0].timestamp ?? 0);
        const tB = Number(pts[1].timestamp ?? 0);
        const tMin = Math.min(tA, tB);
        const tMax = Math.max(tA, tB);
        const spanBars = extBars.filter((b) => b.time >= tMin && b.time <= tMax);
        const v0 = Number(pts[0].value ?? 0);
        const v1 = Number(pts[1].value ?? 0);
        if (spanBars.length >= 3 && Math.abs(v1 - v0) > 1e-9) {
          const m = spanBars.length;
          let sumX = 0;
          let sumY = 0;
          let sumXX = 0;
          let sumXY = 0;
          for (let i = 0; i < m; i++) {
            const y = spanBars[i].close;
            sumX += i;
            sumY += y;
            sumXX += i * i;
            sumXY += i * y;
          }
          const denom = m * sumXX - sumX * sumX;
          if (Math.abs(denom) > 1e-9) {
            const slope = (m * sumXY - sumX * sumY) / denom;
            const intercept = (sumY - slope * sumX) / m;
            let sse = 0;
            for (let i = 0; i < m; i++) {
              const resid = spanBars[i].close - (intercept + slope * i);
              sse += resid * resid;
            }
            const sigma = Math.sqrt(sse / m);
            const leftPrice = intercept;
            const rightPrice = intercept + slope * (m - 1);
            const isLeftFirst = p1.x <= p2.x;
            const startPrice = isLeftFirst ? leftPrice : rightPrice;
            const endPrice = isLeftFirst ? rightPrice : leftPrice;
            midEndPrice = endPrice;
            widthVal = 4 * sigma;
            const toY = (price: number) =>
              yAxis ? yAxis.convertToPixel(price) : p1.y + ((price - v0) * (p2.y - p1.y)) / (v1 - v0);
            midStartY = toY(startPrice);
            midEndY = toY(endPrice);
            bandPx = Math.max(6, Math.abs(toY(endPrice + 2 * sigma) - midEndY));
          }
        }
      }

      const dx = p2.x - p1.x;
      const midSlope = Math.abs(dx) > 1e-6 ? (midEndY - midStartY) / dx : 0;
      let sx1 = p1.x;
      let sy1 = midStartY;
      let sx2 = p2.x;
      let sy2 = midEndY;
      if (ext.extendLeft && Math.abs(dx) > 1e-6) {
        const lx = p1.x <= p2.x ? 0 : bounding.width;
        if (p1.x <= p2.x) { sy1 = midStartY + midSlope * (lx - p1.x); sx1 = lx; }
        else { sy2 = midEndY + midSlope * (lx - p2.x); sx2 = lx; }
      }
      if (ext.extendRight && Math.abs(dx) > 1e-6) {
        const rx = p1.x <= p2.x ? bounding.width : 0;
        if (p1.x <= p2.x) { sy2 = midEndY + midSlope * (rx - p2.x); sx2 = rx; }
        else { sy1 = midStartY + midSlope * (rx - p1.x); sx1 = rx; }
      }

      const figs: any[] = [
        {
          type: "polygon",
          attrs: {
            coordinates: [
              { x: sx1, y: sy1 - bandPx },
              { x: sx2, y: sy2 - bandPx },
              { x: sx2, y: sy2 + bandPx },
              { x: sx1, y: sy1 + bandPx },
            ],
          },
          styles: { style: "fill", color: `${color}1f` },
        },
        { type: "line", attrs: { coordinates: [{ x: sx1, y: sy1 - bandPx }, { x: sx2, y: sy2 - bandPx }] }, styles: { color, size: 1 } },
        { type: "line", attrs: { coordinates: [{ x: sx1, y: sy1 + bandPx }, { x: sx2, y: sy2 + bandPx }] }, styles: { color, size: 1 } },
      ];
      if (ext.showMidline !== false) {
        figs.push({
          type: "line",
          attrs: { coordinates: [{ x: sx1, y: sy1 }, { x: sx2, y: sy2 }] },
          styles: { color, size: 1.5, style: "dashed" },
        });
      }
      figs.push(buildLineMidHandle(p1, p2, color, Boolean(ext.isSelected || ext.isHovered)));
      if ((ext.showStats || ext.isSelected || ext.isHovered) && widthVal > 0 && midEndPrice > 0) {
        const pct = (widthVal / midEndPrice) * 100;
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: (p1.x + p2.x) / 2, y: (midStartY + midEndY) / 2 - 12, text: `±2σ ${formatDrawingPrice(widthVal, ext.symbol, chart?.getSymbol?.()?.pricePrecision)} (${pct.toFixed(2)}%)`, align: "center" },
          styles: { style: "fill", color: getContrastTextColor(color), size: 10, weight: "bold", backgroundColor: color, paddingLeft: 5, paddingRight: 5, paddingTop: 2, paddingBottom: 2, borderRadius: 3 },
        });
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const [p1, p2] = coordinates;
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const color = (overlay.styles as any)?.line?.color || "#06b6d4";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const out: any[] = [];
      const b1 = buildYAxisPriceBadge({ y: p1.y, price: v0, color, symbol: ext.symbol, chart, bounding, yAxis });
      const b2 = buildYAxisPriceBadge({ y: p2.y, price: v1, color, symbol: ext.symbol, chart, bounding, yAxis });
      if (b1) out.push(b1);
      if (b2 && Math.abs(p2.y - p1.y) > 8) out.push(b2);
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxDisjointChannel",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#a855f7";
      if (coordinates.length === 2) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size: 1.5 } }];
      }
      const [p0, p1, p2] = coordinates;
      const dx = p1.x - p0.x;
      const p3 = coordinates[3] ?? { x: p2.x + dx, y: p2.y + (p1.y - p0.y) * 0.6 };
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        showMidline?: boolean;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const figs: any[] = [
        {
          type: "polygon",
          attrs: { coordinates: [p0, p1, p3, p2] },
          styles: { style: "fill", color: `${color}1c` },
        },
        { type: "line", attrs: { coordinates: [p0, p1] }, styles: { color, size: 1.5 } },
        { type: "line", attrs: { coordinates: [p2, p3] }, styles: { color, size: 1.5 } },
      ];
      if (ext.showMidline) {
        figs.push({
          type: "line",
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 },
              { x: (p1.x + p3.x) / 2, y: (p1.y + p3.y) / 2 },
            ],
          },
          styles: { color, size: 1, style: "dashed", dashedValue: [5, 4] },
        });
      }
      figs.push(buildLineMidHandle(p0, p1, color, Boolean(ext.isSelected || ext.isHovered)));
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 3 || !isYAxisBadgeEnabled(overlay)) return [];
      const v1 = Number(overlay.points?.[1]?.value);
      const v3 = Number(overlay.points?.[3]?.value ?? overlay.points?.[2]?.value);
      const color = (overlay.styles as any)?.line?.color || "#a855f7";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const out: any[] = [];
      if (Number.isFinite(v1)) {
        const b1 = buildYAxisPriceBadge({ y: coordinates[1].y, price: v1, color, symbol: ext.symbol, chart, bounding, yAxis });
        if (b1) out.push(b1);
      }
      const pEnd = coordinates[3] ?? coordinates[2];
      if (pEnd && Number.isFinite(v3)) {
        const b2 = buildYAxisPriceBadge({ y: pEnd.y, price: v3, color, symbol: ext.symbol, chart, bounding, yAxis });
        if (b2 && Math.abs(pEnd.y - coordinates[1].y) > 8) out.push(b2);
      }
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxEllipse",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const cx = (p1.x + p2.x) / 2;
      const cy = (p1.y + p2.y) / 2;
      const rx = Math.max(6, Math.abs(p2.x - p1.x) / 2);
      const ry = Math.max(6, Math.abs(p2.y - p1.y) / 2);
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= 36; i++) {
        const th = (i / 36) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(th) * rx, y: cy + Math.sin(th) * ry });
      }
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      return [
        {
          type: "polygon",
          attrs: { coordinates: pts },
          styles: { style: "stroke_fill", color: `${color}22`, borderColor: color, borderSize: 1.5 },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxArc",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#f59e0b";
      if (coordinates.length === 2) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size: 1.5, style: "dashed" } }];
      }
      const [p0, p1, p2] = coordinates;
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const inv = 1 - t;
        pts.push({
          x: inv * inv * p0.x + 2 * inv * t * p2.x + t * t * p1.x,
          y: inv * inv * p0.y + 2 * inv * t * p2.y + t * t * p1.y,
        });
      }
      return [{ type: "line", attrs: { coordinates: pts }, styles: { color, size: 2 } }];
    },
  });

  kc.registerOverlay({
    name: "mxABCD",
    totalStep: 5,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#06b6d4";
      const labels = ["A", "B", "C", "D"];
      const figs: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size: 2 } }];
      coordinates.forEach((c, idx) => {
        figs.push({
          type: "text",
          attrs: { x: c.x - 4, y: c.y - 12, text: labels[idx] ?? "" },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxHeadShoulders",
    totalStep: 7,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#ef4444";
      const labels = ["Base", "LS", "NL1", "Head", "NL2", "RS"];
      const figs: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size: 2 } }];
      if (coordinates.length >= 5) {
        figs.push({
          type: "line",
          attrs: { coordinates: [coordinates[2], coordinates[4]] },
          styles: { color: "#f59e0b", size: 1.5, style: "dashed" },
        });
      }
      coordinates.forEach((c, idx) => {
        if (!labels[idx]) return;
        figs.push({
          type: "text",
          attrs: { x: c.x, y: c.y - 12, text: labels[idx], align: "center" },
          styles: { style: "fill", color, size: 10, backgroundColor: "transparent" },
        });
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxHighlighter",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const lineStyle = (overlay.styles as any)?.line;
      const color = lineStyle?.color || "#f59e0b";
      const size = Math.max(8, (lineStyle?.size || 2) * 5);
      return [
        {
          type: "line",
          attrs: { coordinates },
          styles: { color: `${color}66`, size },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxGhostFeed",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const steps = 12;
      const dx = (p2.x - p1.x) / steps;
      const v1 = Number(overlay.points[0]?.value ?? 0);
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        ghostSeed?: number;
      };
      const dataList = (chart?.getDataList?.() ?? []) as Array<{ high: number; low: number; close: number }>;
      const tail = dataList.slice(-15);
      let atrPx = Math.max(8, Math.abs(p2.y - p1.y) * 0.14);
      if (tail.length >= 2 && yAxis && v1 > 0) {
        let trSum = 0;
        for (let i = 1; i < tail.length; i++) {
          const prevC = tail[i - 1].close;
          const b = tail[i];
          trSum += Math.max(b.high - b.low, Math.abs(b.high - prevC), Math.abs(b.low - prevC));
        }
        const atr = trSum / (tail.length - 1);
        const pxSpan = Math.abs(yAxis.convertToPixel(v1 + atr) - yAxis.convertToPixel(v1));
        if (Number.isFinite(pxSpan) && pxSpan > 2) atrPx = pxSpan * 0.85;
      }
      const idStr = String(overlay.id || "ghost");
      let hash = (ext.ghostSeed ?? 0) * 131 + 17;
      for (let i = 0; i < idStr.length; i++) hash = (hash * 31 + idStr.charCodeAt(i)) >>> 0;
      const color = (overlay.styles as any)?.line?.color || "#a855f7";
      const figs: any[] = [];
      let prevY = p1.y;
      for (let i = 0; i < steps; i++) {
        hash = (hash * 1664525 + 1013904223) >>> 0;
        const r1 = (hash % 1000) / 1000;
        hash = (hash * 1664525 + 1013904223) >>> 0;
        const r2 = (hash % 1000) / 1000;
        const tTarget = (i + 1) / steps;
        const anchorY = p1.y + (p2.y - p1.y) * tTarget;
        const nextY = i === steps - 1 ? p2.y : anchorY + (r1 - 0.5) * atrPx * 1.1;
        const cx = p1.x + dx * (i + 0.5);
        const top = Math.min(prevY, nextY);
        const bodyH = Math.max(3, Math.abs(nextY - prevY));
        const wickTop = top - r2 * atrPx * 0.45;
        const wickBot = top + bodyH + (1 - r2) * atrPx * 0.45;
        const isBull = nextY <= prevY;
        const barCol = isBull ? color : `${color}b0`;
        figs.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: cx, y: wickTop }, { x: cx, y: wickBot }] },
          styles: { color: `${color}aa`, size: 1 },
        });
        figs.push({
          type: "rect",
          ignoreEvent: true,
          attrs: { x: cx - Math.max(2, Math.abs(dx) * 0.32), y: top, width: Math.max(4, Math.abs(dx) * 0.64), height: bodyH },
          styles: { style: "stroke_fill", color: isBull ? `${color}55` : `${color}22`, borderColor: barCol, borderSize: 1 },
        });
        prevY = nextY;
      }
      return figs;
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
    name: "mxToolAnchor",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const ext = (overlay.extendData ?? {}) as { label?: string; color?: string };
      const col = ext.color || "#f59e0b";
      const lbl = (ext.label || "P").trim();
      const { x, y } = coordinates[0];
      return [
        {
          type: "circle",
          attrs: { x, y, r: 5.5 },
          styles: { style: "stroke_fill", color: col, borderColor: "#ffffff", borderSize: 1.5 },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x, y: y - 12, text: lbl, align: "center", baseline: "bottom" },
          styles: {
            style: "fill",
            color: "#ffffff",
            backgroundColor: col,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
            size: 10,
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

  kc.registerOverlay({
    name: "mxAnchoredVwap",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (coordinates.length < 1 || !chart || !xAxis || !yAxis) return [];
      const dataList = chart.getDataList?.() ?? [];
      const anchorTs = Number(overlay.points?.[0]?.timestamp ?? 0);
      const color = (overlay.styles as any)?.line?.color || "#06b6d4";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        vwapSource?: "hlc3" | "close" | "hl2" | "ohlc4";
        vwapBands?: number;
      };
      const source = ext.vwapSource ?? "hlc3";
      const bandsCount = Math.max(0, Math.min(3, Number(ext.vwapBands ?? 1)));
      if (!dataList.length || !anchorTs) {
        return [
          {
            type: "circle",
            attrs: { x: coordinates[0].x, y: coordinates[0].y, r: 5 },
            styles: { style: "fill", color },
          },
        ];
      }
      let startIdx = dataList.findIndex((b) => b.timestamp >= anchorTs);
      if (startIdx < 0) startIdx = dataList.length - 1;
      const mainLine: Array<{ x: number; y: number }> = [];
      const upperBands: Array<Array<{ x: number; y: number }>> = [[], [], []];
      const lowerBands: Array<Array<{ x: number; y: number }>> = [[], [], []];
      let sumPv = 0;
      let sumPv2 = 0;
      let sumV = 0;
      let lastVwap = dataList[startIdx]?.close ?? 0;
      for (let i = startIdx; i < dataList.length; i++) {
        const b = dataList[i];
        const tp =
          source === "close"
            ? b.close
            : source === "hl2"
              ? (b.high + b.low) / 2
              : source === "ohlc4"
                ? (b.open + b.high + b.low + b.close) / 4
                : (b.high + b.low + b.close) / 3;
        const v = Math.max(1e-6, b.volume ?? 1);
        sumPv += tp * v;
        sumPv2 += tp * tp * v;
        sumV += v;
        const vwap = sumPv / sumV;
        lastVwap = vwap;
        const variance = Math.max(0, sumPv2 / sumV - vwap * vwap);
        const std = Math.sqrt(variance);
        const x = xAxis.convertToPixel(i);
        mainLine.push({ x, y: yAxis.convertToPixel(vwap) });
        for (let k = 0; k < bandsCount; k++) {
          const mult = k + 1;
          upperBands[k].push({ x, y: yAxis.convertToPixel(vwap + std * mult) });
          lowerBands[k].push({ x, y: yAxis.convertToPixel(vwap - std * mult) });
        }
      }
      const figs: any[] = [
        { type: "circle", attrs: { x: coordinates[0].x, y: coordinates[0].y, r: 4 }, styles: { style: "fill", color } },
      ];
      if (mainLine.length >= 2) {
        figs.push({ type: "line", attrs: { coordinates: mainLine }, styles: { color, size: 1.8 } });
        for (let k = 0; k < bandsCount; k++) {
          const alpha = k === 0 ? "88" : k === 1 ? "55" : "38";
          figs.push({ type: "line", attrs: { coordinates: upperBands[k] }, styles: { color: `${color}${alpha}`, size: 1, style: "dashed" } });
          figs.push({ type: "line", attrs: { coordinates: lowerBands[k] }, styles: { color: `${color}${alpha}`, size: 1, style: "dashed" } });
        }
        const tip = mainLine[mainLine.length - 1];
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: tip.x + 6, y: tip.y, text: `AVWAP ${formatAIPricePlain(lastVwap)}`, baseline: "middle" },
          styles: { style: "fill", color: "#fff", size: 10, backgroundColor: color, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 3 },
        });
      }
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxFixedVp",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (coordinates.length < 2 || !chart || !xAxis || !yAxis) return [];
      const dataList = chart.getDataList?.() ?? [];
      const tsA = Math.min(Number(overlay.points?.[0]?.timestamp ?? 0), Number(overlay.points?.[1]?.timestamp ?? 0));
      const tsB = Math.max(Number(overlay.points?.[0]?.timestamp ?? 0), Number(overlay.points?.[1]?.timestamp ?? 0));
      const slice = dataList.filter((b) => b.timestamp >= tsA && b.timestamp <= tsB);
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const minX = Math.min(coordinates[0].x, coordinates[1].x);
      const maxX = Math.max(coordinates[0].x, coordinates[1].x);
      const vp = computeVolumeProfileBins(slice, 28);
      if (!vp) {
        return [
          {
            type: "rect",
            attrs: {
              x: minX,
              y: Math.min(coordinates[0].y, coordinates[1].y),
              width: Math.max(4, maxX - minX),
              height: Math.max(4, Math.abs(coordinates[1].y - coordinates[0].y)),
            },
            styles: { style: "stroke", borderColor: color, borderSize: 1 },
          },
        ];
      }
      const maxBarW = Math.max(24, (maxX - minX) * 0.65);
      const figs: any[] = [];
      const yVah = yAxis.convertToPixel(vp.vah);
      const yVal = yAxis.convertToPixel(vp.val);
      figs.push({
        type: "rect",
        ignoreEvent: true,
        attrs: { x: minX, y: Math.min(yVah, yVal), width: Math.max(4, maxX - minX), height: Math.max(2, Math.abs(yVal - yVah)) },
        styles: { style: "fill", color: `${color}14` },
      });
      for (let i = 0; i < vp.bins.length; i++) {
        const v = vp.bins[i];
        const yTop = yAxis.convertToPixel(vp.lo + (i + 1) * vp.step);
        const yBot = yAxis.convertToPixel(vp.lo + i * vp.step);
        const barH = Math.max(2, Math.abs(yBot - yTop) - 1);
        const barW = (v / vp.maxBin) * maxBarW;
        const buyW = v > 0 ? (vp.buyBins[i] / v) * barW : barW * 0.5;
        const sellW = Math.max(0, barW - buyW);
        const topY = Math.min(yTop, yBot);
        if (i === vp.pocIdx) {
          figs.push({ type: "rect", attrs: { x: minX, y: topY, width: Math.max(2, barW), height: barH }, styles: { style: "fill", color: "rgba(245, 158, 11, 0.85)" } });
        } else {
          figs.push({ type: "rect", attrs: { x: minX, y: topY, width: Math.max(1, buyW), height: barH }, styles: { style: "fill", color: "rgba(34, 197, 94, 0.45)" } });
          figs.push({ type: "rect", attrs: { x: minX + buyW, y: topY, width: Math.max(1, sellW), height: barH }, styles: { style: "fill", color: "rgba(239, 68, 68, 0.42)" } });
        }
      }
      const pocY = yAxis.convertToPixel(vp.poc);
      figs.push({ type: "line", attrs: { coordinates: [{ x: minX, y: yVah }, { x: maxX, y: yVah }] }, styles: { color: "#38bdf8", size: 1, style: "dashed" } });
      figs.push({ type: "line", attrs: { coordinates: [{ x: minX, y: yVal }, { x: maxX, y: yVal }] }, styles: { color: "#38bdf8", size: 1, style: "dashed" } });
      figs.push({ type: "line", attrs: { coordinates: [{ x: minX, y: pocY }, { x: maxX, y: pocY }] }, styles: { color: "#f59e0b", size: 1.5, style: "dashed" } });
      figs.push({
        type: "text",
        ignoreEvent: true,
        attrs: { x: maxX + 4, y: pocY, text: `POC ${formatAIPricePlain(vp.poc)} | VA ${formatAIPricePlain(vp.val)}–${formatAIPricePlain(vp.vah)}`, baseline: "middle" },
        styles: { style: "fill", color: "#fff", size: 10, backgroundColor: "#b45309", paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 3 },
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxGannStar",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c, edge] = coordinates;
      const r = Math.max(24, Math.hypot(edge.x - c.x, edge.y - c.y));
      const color = (overlay.styles as any)?.line?.color || "#f59e0b";
      const figs: any[] = [
        { type: "circle", attrs: { x: c.x, y: c.y, r }, styles: { style: "stroke", borderColor: `${color}66`, borderSize: 1 } },
      ];
      for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4;
        figs.push({
          type: "line",
          attrs: { coordinates: [c, { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r }] },
          styles: { color, size: k % 2 === 0 ? 1.3 : 1, style: k % 2 === 0 ? "solid" : "dashed" },
        });
      }
      const d = r * 0.7071;
      figs.push({
        type: "polygon",
        attrs: {
          coordinates: [
            { x: c.x, y: c.y - r },
            { x: c.x + d, y: c.y },
            { x: c.x, y: c.y + r },
            { x: c.x - d, y: c.y },
          ],
        },
        styles: { style: "stroke", borderColor: `${color}99`, borderSize: 1 },
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxPolyline",
    totalStep: 6,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const size = (overlay.styles as any)?.line?.size || 1.8;
      return [{ type: "line", attrs: { coordinates }, styles: { color, size } }];
    },
  });

  kc.registerOverlay({
    name: "mxRotatedRect",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      if (coordinates.length < 3) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size: 1.5 } }];
      }
      const [p0, p1, p2] = coordinates;
      const vx = p1.x - p0.x;
      const vy = p1.y - p0.y;
      const len = Math.max(1e-6, Math.hypot(vx, vy));
      const nx = -vy / len;
      const ny = vx / len;
      const proj = (p2.x - p0.x) * nx + (p2.y - p0.y) * ny;
      const ox = nx * proj;
      const oy = ny * proj;
      return [
        {
          type: "polygon",
          attrs: {
            coordinates: [
              p0,
              p1,
              { x: p1.x + ox, y: p1.y + oy },
              { x: p0.x + ox, y: p0.y + oy },
            ],
          },
          styles: { style: "stroke_fill", color: `${color}22`, borderColor: color, borderSize: 1.5 },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxPin",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const { x, y } = coordinates[0];
      const color = (overlay.styles as any)?.line?.color || "#ef4444";
      const label = typeof overlay.extendData === "string" && overlay.extendData.trim() ? overlay.extendData.trim() : "📍";
      return [
        { type: "line", attrs: { coordinates: [{ x, y }, { x, y: y - 16 }] }, styles: { color, size: 1.6 } },
        { type: "circle", attrs: { x, y: y - 20, r: 6 }, styles: { style: "fill", color } },
        ...(label !== "📍"
          ? [
              {
                type: "text",
                attrs: { x: x + 10, y: y - 20, text: label, align: "left", baseline: "middle" },
                styles: { style: "fill", color: "#ffffff", size: 10, backgroundColor: color, paddingLeft: 5, paddingRight: 5, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
              },
            ]
          : []),
      ];
    },
  });

  kc.registerOverlay({
    name: "mxEmoji",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const { x, y } = coordinates[0];
      const text = typeof overlay.extendData === "string" && overlay.extendData.trim() ? overlay.extendData.trim() : "🔥";
      return [
        {
          type: "text",
          attrs: { x, y, text, align: "center", baseline: "middle" },
          styles: { style: "fill", color: "#ffffff", size: 18, backgroundColor: "transparent" },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxTableNote",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const { x, y } = coordinates[0];
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const raw =
        typeof overlay.extendData === "string" && overlay.extendData.trim()
          ? overlay.extendData.trim()
          : "Setup | Bullish\nR:R | 1:3";
      const rows = raw.split(/\r?\n/).slice(0, 5);
      const w = 136;
      const rowH = 18;
      const figs: any[] = [
        {
          type: "rect",
          attrs: { x, y, width: w, height: rows.length * rowH + 6 },
          styles: { style: "stroke_fill", color: "rgba(15, 23, 42, 0.9)", borderColor: color, borderSize: 1.2 },
        },
      ];
      rows.forEach((r, idx) => {
        figs.push({
          type: "text",
          attrs: { x: x + 8, y: y + 12 + idx * rowH, text: r.slice(0, 22), align: "left", baseline: "middle" },
          styles: { style: "fill", color: "#f8fafc", size: 10, backgroundColor: "transparent" },
        });
      });
      return figs;
    },
  });

  const _mxImgCache = new Map<
    string,
    { img: HTMLImageElement; status: "loading" | "loaded" | "error" }
  >();

  const getCachedOverlayImage = (url: string) => {
    if (typeof Image === "undefined") return null;
    if (!/^(https?:\/\/|data:image\/)/i.test(url)) return null;
    const hit = _mxImgCache.get(url);
    if (hit) return hit;
    const img = new Image();
    img.crossOrigin = "anonymous";
    const rec: { img: HTMLImageElement; status: "loading" | "loaded" | "error" } = {
      img,
      status: "loading",
    };
    img.onload = () => {
      rec.status = img.naturalWidth > 0 ? "loaded" : "error";
    };
    img.onerror = () => {
      rec.status = "error";
    };
    img.src = url;
    _mxImgCache.set(url, rec);
    return rec;
  };

  if (typeof (kc as any).registerFigure === "function") {
    (kc as any).registerFigure({
      name: "mxImageBox",
      checkEventOn: (coordinate: { x: number; y: number }, attrs: any) => {
        if (!attrs) return false;
        return (
          coordinate.x >= attrs.x &&
          coordinate.x <= attrs.x + attrs.width &&
          coordinate.y >= attrs.y &&
          coordinate.y <= attrs.y + attrs.height
        );
      },
      draw: (ctx: CanvasRenderingContext2D, attrs: any, styles: any) => {
        const { x, y, width, height, url, caption } = attrs;
        const borderCol = styles?.borderColor || "#7c3aed";
        const entry = url ? getCachedOverlayImage(url) : null;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, width, height);
        ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
        ctx.fill();
        if (entry && entry.status === "loaded" && entry.img.naturalWidth > 0) {
          ctx.clip();
          try {
            ctx.drawImage(entry.img, x, y, width, height);
          } catch {
            // ignore tainted/cross-origin fallback
          }
          ctx.restore();
          ctx.save();
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x, y, width, height);
        } else {
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x, y, width, height);
          ctx.fillStyle = "#e2e8f0";
          ctx.font = '12px "IBM Plex Sans Arabic", Inter, sans-serif';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`🖼 ${caption}`, x + width / 2, y + height / 2);
        }
        ctx.restore();
      },
    });
  }

  kc.registerOverlay({
    name: "mxImage",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const c0 = coordinates[0];
      const c1 = coordinates[1];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const raw = typeof overlay.extendData === "string" && overlay.extendData.trim() ? overlay.extendData.trim() : "Chart Snapshot";
      const isUrl = /^(https?:\/\/|data:image\/)/i.test(raw);
      const caption = raw.replace(/^https?:\/\/.*\//, "").slice(0, 24) || "Image Overlay";
      const entry = isUrl ? getCachedOverlayImage(raw) : null;
      const w = c1
        ? Math.max(80, Math.abs(c1.x - c0.x))
        : entry?.status === "loaded"
          ? 180
          : 156;
      const h = c1
        ? Math.max(44, Math.abs(c1.y - c0.y))
        : entry?.status === "loaded" && entry.img.naturalWidth > 0
          ? Math.max(60, Math.min(220, Math.round(w * (entry.img.naturalHeight / entry.img.naturalWidth))))
          : 40;
      const x = c1 ? Math.min(c0.x, c1.x) : c0.x;
      const y = c1 ? Math.min(c0.y, c1.y) : c0.y;
      if (typeof (kc as any).registerFigure === "function") {
        return [
          {
            type: "mxImageBox",
            attrs: { x, y, width: w, height: h, url: isUrl ? raw : "", caption },
            styles: { borderColor: color },
          },
        ];
      }
      return [
        {
          type: "rect",
          attrs: { x, y, width: w, height: h },
          styles: { style: "stroke_fill", color: "rgba(15, 23, 42, 0.85)", borderColor: color, borderSize: 1.5 },
        },
        {
          type: "text",
          attrs: { x: x + w / 2, y: y + h / 2, text: `🖼 ${caption}`, align: "center", baseline: "middle" },
          styles: { style: "fill", color: "#e2e8f0", size: 12, backgroundColor: "transparent" },
        },
      ];
    },
  });

  // ── Phase 3B AI Overlays ─────────────────────────────────────────────────
  const tsToX = (chart: any, xAxis: any, ts: number): number => {
    const dataList = chart.getDataList?.() ?? [];
    const n = dataList.length;
    if (!n) return 0;
    const lastTs = dataList[n - 1].timestamp;
    const xLast = xAxis.convertToPixel(n - 1);
    if (ts <= lastTs) {
      let idx = 0;
      for (let i = 0; i < n; i++) {
        if (dataList[i].timestamp >= ts) {
          idx = i;
          break;
        }
      }
      return xAxis.convertToPixel(idx);
    }
    const xPrev = xAxis.convertToPixel(Math.max(0, n - 2));
    const barPx = Math.max(4, Math.abs(xLast - xPrev));
    const stepMs = n > 1 ? Math.max(60_000, lastTs - dataList[Math.max(0, n - 2)].timestamp) : 3_600_000;
    return xLast + ((ts - lastTs) / stepMs) * barPx;
  };

  kc.registerOverlay({
    name: "aiWyckoff",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        schematic?: string;
        phase?: string;
        direction?: "bullish" | "bearish";
        rangeLow?: number;
        rangeHigh?: number;
        creekOrIce?: number;
        timeStart?: number;
        timeEnd?: number;
        effortVsResultScore?: number;
        events?: Array<{ code: string; price: number; timestamp: number; kind: "bullish" | "bearish" | "neutral" }>;
        theme?: "dark" | "light";
      };
      if (ext.rangeLow == null || ext.rangeHigh == null || !ext.timeStart || !ext.timeEnd) return [];
      const isLight = ext.theme === "light";
      const bull = ext.direction !== "bearish";
      const color = bull ? (isLight ? "#059669" : "#10b981") : (isLight ? "#e11d48" : "#f43f5e");
      const x1 = tsToX(chart, xAxis, ext.timeStart);
      const x2 = Math.max(x1 + 40, tsToX(chart, xAxis, ext.timeEnd));
      const yTop = yAxis.convertToPixel(ext.rangeHigh);
      const yBot = yAxis.convertToPixel(ext.rangeLow);
      const figures: any[] = [
        {
          type: "rect",
          ignoreEvent: true,
          attrs: { x: x1, y: Math.min(yTop, yBot), width: x2 - x1, height: Math.max(12, Math.abs(yBot - yTop)) },
          styles: { style: "stroke_fill", color: `${color}12`, borderColor: `${color}aa`, borderSize: 1.4, borderStyle: "dashed", borderDashedValue: [5, 4] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: x1 + 8,
            y: Math.min(yTop, yBot) + 12,
            text: `WYCKOFF ${(ext.schematic || "range").toUpperCase()} · PHASE ${ext.phase || "B"} · E/R ${ext.effortVsResultScore ?? 0}%`,
            align: "left",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
      ];

      if (ext.creekOrIce != null) {
        const yCreek = yAxis.convertToPixel(ext.creekOrIce);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y: yCreek }, { x: x2, y: yCreek }] },
          styles: { color: "#f59e0b", size: 1.2, style: "dashed", dashedValue: [4, 3] },
        });
      }

      for (const ev of ext.events ?? []) {
        const ex = tsToX(chart, xAxis, ev.timestamp);
        const ey = yAxis.convertToPixel(ev.price);
        const evColor = ev.kind === "bullish" ? "#22c55e" : ev.kind === "bearish" ? "#ef4444" : "#f59e0b";
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: ex, y: ev.kind === "bearish" ? ey - 14 : ey + 14, text: ev.code, align: "center", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: evColor,
            paddingLeft: 5,
            paddingRight: 5,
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
    name: "aiChartPattern",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        name?: string;
        bias?: "bullish" | "bearish" | "neutral";
        confidence?: number;
        targetPrice?: number | null;
        targetTime?: number | null;
        necklinePrice?: number | null;
        points?: Array<{ label?: string; price: number; timestamp: number }>;
        upperTrendline?: [{ timestamp: number; price: number }, { timestamp: number; price: number }] | null;
        lowerTrendline?: [{ timestamp: number; price: number }, { timestamp: number; price: number }] | null;
        necklineLine?: [{ timestamp: number; price: number }, { timestamp: number; price: number }] | null;
        symbol?: string;
        theme?: "dark" | "light";
      };
      const isLight = ext.theme === "light";
      const color =
        ext.bias === "bullish"
          ? (isLight ? "#059669" : "#22c55e")
          : ext.bias === "bearish"
            ? (isLight ? "#e11d48" : "#ef4444")
            : "#38bdf8";

      const toPx = (pt: { timestamp: number; price: number }) => ({
        x: tsToX(chart, xAxis, pt.timestamp),
        y: yAxis.convertToPixel(pt.price),
      });

      const figures: any[] = [];
      const pts = ext.points ?? [];
      if (pts.length >= 2) {
        const coords = pts.map(toPx);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: coords },
          styles: { color, size: 2, style: "solid" },
        });
        pts.forEach((p, idx) => {
          if (!p.label) return;
          const c = coords[idx];
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: { x: c.x, y: c.y - 10, text: p.label, align: "center", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: color,
              paddingLeft: 4,
              paddingRight: 4,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          });
        });
      }

      if (ext.upperTrendline) {
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: ext.upperTrendline.map(toPx) },
          styles: { color, size: 1.6, style: "solid" },
        });
      }
      if (ext.lowerTrendline) {
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: ext.lowerTrendline.map(toPx) },
          styles: { color, size: 1.6, style: "solid" },
        });
      }
      if (ext.necklineLine) {
        const nl = ext.necklineLine.map(toPx);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: nl },
          styles: { color: "#f59e0b", size: 1.5, style: "dashed", dashedValue: [5, 4] },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: (nl[0].x + nl[1].x) / 2,
            y: (nl[0].y + nl[1].y) / 2 - 12,
            text: `${ext.name || "Pattern"} · ${ext.confidence ?? 70}%`,
            align: "center",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }

      if (ext.targetPrice && ext.targetPrice > 0) {
        const dataList = chart.getDataList?.() ?? [];
        const lastTs = dataList[dataList.length - 1]?.timestamp ?? Date.now();
        const xStart = tsToX(chart, xAxis, lastTs);
        const xEnd = ext.targetTime ? tsToX(chart, xAxis, ext.targetTime) : xStart + 60;
        const yT = yAxis.convertToPixel(ext.targetPrice);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: xStart, y: yT }, { x: xEnd, y: yT }] },
          styles: { color: "#a855f7", size: 1.5, style: "dashed", dashedValue: [4, 4] },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: xEnd,
            y: yT - 10,
            text: `TARGET ${formatAIPricePlain(ext.targetPrice, ext.symbol)}`,
            align: "right",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "rgba(168, 85, 247, 0.92)",
            paddingLeft: 5,
            paddingRight: 5,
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
    name: "aiLiquidity",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        equalLevels?: Array<{ kind: "EQH" | "EQL"; price: number; timeStart: number; timeEnd: number; swept: boolean }>;
        sweeps?: Array<{ kind: string; direction: "bullish" | "bearish"; wickExtreme: number; timestamp: number }>;
        equilibrium?: { eq50: number; zone: string; timeStart: number; timeEnd: number };
        symbol?: string;
        theme?: "dark" | "light";
      };
      const figures: any[] = [];

      if (ext.equilibrium) {
        const x1 = tsToX(chart, xAxis, ext.equilibrium.timeStart);
        const x2 = Math.max(x1 + 50, tsToX(chart, xAxis, ext.equilibrium.timeEnd));
        const yEq = yAxis.convertToPixel(ext.equilibrium.eq50);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y: yEq }, { x: x2, y: yEq }] },
          styles: { color: "#a855f7", size: 1.4, style: "dashed", dashedValue: [6, 4] },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: yEq - 10, text: `50% EQ · ${formatAIPricePlain(ext.equilibrium.eq50, ext.symbol)}`, align: "right", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "rgba(168, 85, 247, 0.9)",
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        });
      }

      for (const eq of ext.equalLevels ?? []) {
        const x1 = tsToX(chart, xAxis, eq.timeStart);
        const x2 = Math.max(x1 + 30, tsToX(chart, xAxis, eq.timeEnd));
        const y = yAxis.convertToPixel(eq.price);
        const color = eq.kind === "EQH" ? "#f59e0b" : "#06b6d4";
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y }, { x: x2, y }] },
          styles: { color, size: 1.3, style: eq.swept ? "dashed" : "solid", dashedValue: [4, 3] },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 4, y: eq.kind === "EQH" ? y - 9 : y + 9, text: `${eq.kind}${eq.swept ? " (Swept)" : ""}`, align: "right", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        });
      }

      for (const sw of ext.sweeps ?? []) {
        const x = tsToX(chart, xAxis, sw.timestamp);
        const y = yAxis.convertToPixel(sw.wickExtreme);
        const color = sw.direction === "bullish" ? "#22c55e" : "#ef4444";
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x, y: sw.direction === "bullish" ? y + 12 : y - 12, text: `⚡ ${sw.kind}`, align: "center", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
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
    name: "aiDivergence",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        indicator?: string;
        kind?: "regular" | "hidden";
        direction?: "bullish" | "bearish";
        p1?: { price: number; oscValue: number; timestamp: number };
        p2?: { price: number; oscValue: number; timestamp: number };
      };
      if (!ext.p1 || !ext.p2) return [];
      const c1 = { x: tsToX(chart, xAxis, ext.p1.timestamp), y: yAxis.convertToPixel(ext.p1.price) };
      const c2 = { x: tsToX(chart, xAxis, ext.p2.timestamp), y: yAxis.convertToPixel(ext.p2.price) };
      const bull = ext.direction !== "bearish";
      const color = bull ? "#10b981" : "#f43f5e";
      const tag = `${ext.kind === "hidden" ? "HID" : "REG"} ${bull ? "BULL" : "BEAR"} ${ext.indicator || "RSI"}`;
      return [
        {
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [c1, c2] },
          styles: { color, size: 2, style: ext.kind === "hidden" ? "dashed" : "solid", dashedValue: [5, 4] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: c2.x, y: bull ? c2.y + 14 : c2.y - 14, text: tag, align: "center", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "aiVolumeProfile",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, bounding, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        poc?: number;
        npocs?: number[];
        vah?: number;
        val?: number;
        vwap?: number;
        vwapUpper1?: number;
        vwapLower1?: number;
        bins?: Array<{ priceLow: number; priceHigh: number; volume: number; isValueArea: boolean; isPoc: boolean }>;
        timeStart?: number;
        timeEnd?: number;
        symbol?: string;
        theme?: "dark" | "light";
      };
      const bins = ext.bins ?? [];
      if (!bins.length || ext.poc == null || ext.vah == null || ext.val == null) return [];
      const x1 = ext.timeStart ? tsToX(chart, xAxis, ext.timeStart) : 0;
      const x2 = Math.max(bounding.width - 12, ext.timeEnd ? tsToX(chart, xAxis, ext.timeEnd) : bounding.width - 12);
      const maxBarW = Math.min(110, Math.max(48, (x2 - x1) * 0.25));
      const maxVol = Math.max(1e-9, ...bins.map((b) => b.volume));
      const figures: any[] = [];

      // Right-anchored VP histogram
      for (const bin of bins) {
        const yHi = yAxis.convertToPixel(bin.priceHigh);
        const yLo = yAxis.convertToPixel(bin.priceLow);
        const h = Math.max(2, Math.abs(yLo - yHi) - 1);
        const w = (bin.volume / maxVol) * maxBarW;
        figures.push({
          type: "rect",
          ignoreEvent: true,
          attrs: { x: x2 - w, y: Math.min(yHi, yLo), width: w, height: h },
          styles: {
            style: "fill",
            color: bin.isPoc
              ? "rgba(245, 158, 11, 0.72)"
              : bin.isValueArea
                ? "rgba(56, 189, 248, 0.32)"
                : "rgba(148, 163, 184, 0.16)",
          },
        });
      }

      const addLine = (price: number, label: string, color: string, dashed = false) => {
        const y = yAxis.convertToPixel(price);
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [{ x: x1, y }, { x: x2, y }] },
            styles: { color, size: dashed ? 1.2 : 1.7, style: dashed ? "dashed" : "solid", dashedValue: [5, 4] },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: { x: x2 - 6, y: y - 9, text: `${label} ${formatAIPricePlain(price, ext.symbol)}`, align: "right", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: color,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          }
        );
      };

      addLine(ext.poc, "POC", "#f59e0b", false);
      addLine(ext.vah, "VAH", "#38bdf8", true);
      addLine(ext.val, "VAL", "#38bdf8", true);
      if (ext.vwap) addLine(ext.vwap, "VWAP", "#a855f7", false);
      for (const np of (ext.npocs ?? []).slice(0, 2)) {
        addLine(np, "nPOC", "#ec4899", true);
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "aiGannCycles",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, bounding, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        dominantCycleBars?: number;
        nextCycleTurnTime?: number;
        fibTimeZones?: Array<{ label: string; timestamp: number; isProjected: boolean }>;
        squareOf9Levels?: Array<{ label: string; price: number; kind: "support" | "resistance" }>;
        symbol?: string;
      };
      const figures: any[] = [];

      for (const fz of ext.fibTimeZones ?? []) {
        const x = tsToX(chart, xAxis, fz.timestamp);
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [{ x, y: 18 }, { x, y: bounding.height - 16 }] },
            styles: { color: fz.isProjected ? "rgba(168, 85, 247, 0.72)" : "rgba(56, 189, 248, 0.45)", size: 1.1, style: "dashed", dashedValue: [4, 4] },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: { x, y: 14, text: fz.label, align: "center", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: fz.isProjected ? "rgba(168, 85, 247, 0.9)" : "rgba(14, 116, 144, 0.85)",
              paddingLeft: 4,
              paddingRight: 4,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          }
        );
      }

      if (ext.nextCycleTurnTime) {
        const xc = tsToX(chart, xAxis, ext.nextCycleTurnTime);
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [{ x: xc, y: 24 }, { x: xc, y: bounding.height - 16 }] },
            styles: { color: "#f59e0b", size: 1.6, style: "dashed", dashedValue: [5, 3] },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: { x: xc, y: 32, text: `CYCLE TURN (${ext.dominantCycleBars ?? 14}b)`, align: "center", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: "#d97706",
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 3,
            },
          }
        );
      }

      for (const sq of (ext.squareOf9Levels ?? []).slice(0, 4)) {
        const y = yAxis.convertToPixel(sq.price);
        const color = sq.kind === "support" ? "#10b981" : "#ef4444";
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
            styles: { color: `${color}88`, size: 1, style: "dashed", dashedValue: [3, 4] },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: { x: 8, y: y - 9, text: `${sq.label} · ${formatAIPricePlain(sq.price, ext.symbol)}`, align: "left", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: color,
              paddingLeft: 4,
              paddingRight: 4,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          }
        );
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
    zigzag: "MX_ZIGZAG",
    "auto-fib": "MX_AUTO_FIB",
    "chart-patterns": "MX_CHART_PATTERNS",
    vortex: "MX_VORTEX",
    fisher: "MX_FISHER",
    stc: "MX_STC",
    "connors-rsi": "MX_CONNORS_RSI",
    coppock: "MX_COPPOCK",
    dpo: "MX_DPO",
    choppiness: "MX_CHOPPINESS",
    "force-index": "MX_FORCE_INDEX",
    eom: "MX_EOM",
    kvo: "MX_KVO",
    "elder-ray": "MX_ELDER_RAY",
    footprint: "MX_FOOTPRINT",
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
  if (defId === "volume-profile" || defId === "vrp") {
    const period = Math.max(5, Number(paramsMap?.period ?? rawNumericParams[0] ?? 50));
    const bins = Math.max(6, Math.min(120, Number(paramsMap?.rows ?? paramsMap?.bins ?? rawNumericParams[1] ?? 24)));
    return [period, bins];
  }
  if (defId === "footprint") {
    const levels = Math.max(3, Math.min(12, Number(paramsMap?.levels ?? rawNumericParams[0] ?? 6)));
    const ratio = Math.max(1.5, Math.min(10, Number(paramsMap?.imbalanceRatio ?? rawNumericParams[1] ?? 3)));
    return [levels, ratio];
  }
  if (defId === "tpo-profile") {
    const bins = Math.max(8, Math.min(48, Number(paramsMap?.bins ?? rawNumericParams[0] ?? 24)));
    return [bins];
  }
  return rawNumericParams;
}
