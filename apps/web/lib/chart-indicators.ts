import { registerCustomDrawingOverlays } from "@/lib/chart-drawing-overlays";
import type { KLineData, TooltipFeatureStyle } from "klinecharts";
import { detectCandlePatterns } from "@/lib/candle-patterns";
import { formatAIPricePlain } from "@/lib/ai/format";
import type {
  LevelResult,
  PaintBarResult,
  SeriesResult,
  ScriptDrawingObject,
} from "@/lib/scripting/mersadscript/evaluator";
import {
  computeCvdSeries,
  computePivotSeries,
  computeTpoSeries,
  type OhlcBarInput,
  type PivotPeriod,
  type PivotType,
  type TpoSessionRow,
} from "@/lib/quant-indicators";
import {
  alignToBarTimestamp,
  computeBubbleRadius,
  computeBucketAvgSize,
  shouldRenderFootprintText,
} from "@/lib/orderflow-footprint";
import {
  CRYPTO_ONLY_BADGE_AR,
  CRYPTO_ONLY_BADGE_EN,
  type CvdPoint,
  type CvdResetMode,
  type FootprintBar,
  type FootprintDisplayMode,
  type VolumeBubbleCluster,
} from "@/lib/orderflow-types";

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

function parseColorRgb(color: string): [number, number, number] | null {
  const s = color.trim();
  const hex = s.startsWith("#") ? s.slice(1) : null;
  if (hex) {
    if (hex.length === 3 || hex.length === 4) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if ([r, g, b].every(Number.isFinite)) return [r, g, b];
    }
    if (hex.length === 6 || hex.length === 8) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if ([r, g, b].every(Number.isFinite)) return [r, g, b];
    }
  }
  const m = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (m) {
    const r = Math.min(255, Math.max(0, Math.round(Number(m[1]))));
    const g = Math.min(255, Math.max(0, Math.round(Number(m[2]))));
    const b = Math.min(255, Math.max(0, Math.round(Number(m[3]))));
    if ([r, g, b].every(Number.isFinite)) return [r, g, b];
  }
  return null;
}

function hexToRgba(hex: string, alpha: number): string {
  const rgb = parseColorRgb(hex);
  if (rgb) return `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})`;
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
        const h = Math.max(1.5, (r.vol / maxVol) * zoneH);
        const topY = bottomY - h;
        ctx.fillStyle = r.up ? "rgba(16, 185, 129, 0.22)" : "rgba(244, 63, 94, 0.22)";
        ctx.fillRect(x - barW / 2, topY, barW, h);
        // Subtle 1px specular glass top cap
        ctx.fillStyle = r.up ? "rgba(52, 211, 153, 0.55)" : "rgba(251, 113, 133, 0.55)";
        ctx.fillRect(x - barW / 2, topY, barW, 1);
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
    name: "MX_CVD",
    shortName: "CVD",
    series: "normal",
    calcParams: [5],
    figures: [],
    createTooltipDataSource: ({ indicator, crosshair }) => {
      const ext = indicator.extendData as
        | { isCryptoRealFeed?: boolean; isArabic?: boolean }
        | undefined;
      const isAr = Boolean(ext?.isArabic);
      const rows = (indicator.result ?? []) as Array<Partial<CvdPoint> & { _noRealData?: boolean }>;
      const hasData = ext?.isCryptoRealFeed !== false && rows.some((r) => !r._noRealData && typeof r.cvdClose === "number");
      if (!hasData) {
        return {
          name: "CVD",
          calcParamsText: "",
          features: [],
          legends: [
            {
              title: { text: "", color: "#f59e0b" },
              value: {
                text: isAr ? CRYPTO_ONLY_BADGE_AR : CRYPTO_ONLY_BADGE_EN,
                color: "#f59e0b",
              },
            },
          ],
        };
      }
      const idx =
        typeof crosshair.dataIndex === "number" && crosshair.dataIndex >= 0
          ? crosshair.dataIndex
          : rows.length - 1;
      const r = rows[idx];
      const fmtDelta = (v?: number) => {
        if (typeof v !== "number" || !Number.isFinite(v)) return "--";
        const abs = Math.abs(v);
        const sign = v >= 0 ? "+" : "-";
        if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(2)}M`;
        if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(2)}K`;
        return `${sign}${abs.toFixed(2)}`;
      };
      return {
        name: "CVD",
        calcParamsText: "",
        features: [],
        legends: [
          {
            title: { text: "CVD: ", color: "#94a3b8" },
            value: {
              text: fmtDelta(r?.cvdClose),
              color: (r?.cvdClose ?? 0) >= 0 ? "#10b981" : "#f43f5e",
            },
          },
          {
            title: { text: isAr ? "دلتا: " : "Bar Δ: ", color: "#94a3b8" },
            value: {
              text: fmtDelta(r?.barDelta),
              color: (r?.barDelta ?? 0) >= 0 ? "#10b981" : "#f43f5e",
            },
          },
          ...(r?.sessionReset
            ? [
                {
                  title: { text: isAr ? "إعادة: " : "Reset: ", color: "#38bdf8" },
                  value: { text: isAr ? "جلسة جديدة" : "UTC", color: "#38bdf8" },
                },
              ]
            : []),
        ],
      };
    },
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as
        | {
            resetMode?: CvdResetMode;
            visibleFromIdx?: number;
            showDivergence?: boolean;
            isCryptoRealFeed?: boolean;
          }
        | undefined;
      const pivotLookback = Math.max(2, Math.min(15, Number(indicator.calcParams[0] ?? 5)));
      const series = computeCvdSeries(dataList as OhlcBarInput[], {
        resetMode: ext?.resetMode ?? "utc_day",
        visibleFromIdx: ext?.visibleFromIdx,
        showDivergence: ext?.showDivergence ?? true,
        pivotLookback,
        isRealFeed: ext?.isCryptoRealFeed !== false,
      });
      if (!series.isRealTakerData) {
        return dataList.map(() => ({ _noRealData: true }));
      }
      return series.points;
    },
    draw: ({ ctx, chart, indicator, xAxis, bounding }) => {
      const ext = indicator.extendData as
        | {
            style?: "line" | "candles";
            showDivergence?: boolean;
            isCryptoRealFeed?: boolean;
            isArabic?: boolean;
            theme?: "dark" | "light";
          }
        | undefined;
      const isAr = Boolean(ext?.isArabic);
      const isLight = ext?.theme === "light";
      const rows = (indicator.result ?? []) as Array<Partial<CvdPoint> & { _noRealData?: boolean }>;
      const hasData =
        ext?.isCryptoRealFeed !== false &&
        rows.some((r) => !r._noRealData && typeof r.cvdClose === "number");

      if (!hasData) {
        ctx.save();
        const badgeText = isAr ? CRYPTO_ONLY_BADGE_AR : CRYPTO_ONLY_BADGE_EN;
        ctx.font = '600 11px "IBM Plex Sans Arabic", "IBM Plex Mono", sans-serif';
        const tw = ctx.measureText(badgeText).width;
        const pw = tw + 20;
        const ph = 24;
        const px = Math.max(8, (bounding.width - pw) / 2);
        const py = Math.max(8, (bounding.height - ph) / 2);
        ctx.fillStyle = isLight ? "rgba(245, 158, 11, 0.14)" : "rgba(245, 158, 11, 0.16)";
        ctx.strokeStyle = isLight ? "rgba(217, 119, 6, 0.45)" : "rgba(251, 191, 36, 0.45)";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.rect(px, py, pw, ph);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isLight ? "#b45309" : "#fbbf24";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(badgeText, px + pw / 2, py + ph / 2);
        ctx.restore();
        return true;
      }

      const range = chart.getVisibleRange();
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      if (to < from || bounding.height <= 20) return true;

      let minV = 0;
      let maxV = 0;
      for (let i = from; i <= to; i++) {
        const r = rows[i];
        if (!r || typeof r.cvdClose !== "number") continue;
        minV = Math.min(minV, r.cvdLow ?? r.cvdClose, r.cvdOpen ?? r.cvdClose);
        maxV = Math.max(maxV, r.cvdHigh ?? r.cvdClose, r.cvdOpen ?? r.cvdClose);
      }
      const pad = Math.max(1e-6, (maxV - minV) * 0.14);
      minV -= pad;
      maxV += pad;
      const span = Math.max(1e-9, maxV - minV);
      const toY = (v: number) =>
        bounding.height - 10 - ((v - minV) / span) * Math.max(12, bounding.height - 20);

      const barStep =
        to > from ? Math.abs(xAxis.convertToPixel(from + 1) - xAxis.convertToPixel(from)) : 8;
      const styleMode = ext?.style ?? "line";

      ctx.save();
      // Zero baseline
      const zeroY = toY(0);
      ctx.strokeStyle = isLight ? "rgba(71, 85, 105, 0.35)" : "rgba(148, 163, 184, 0.25)";
      ctx.lineWidth = 1;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(0, zeroY);
      ctx.lineTo(bounding.width, zeroY);
      ctx.stroke();
      ctx.setLineDash([]);

      // Session reset hairlines
      ctx.strokeStyle = isLight ? "rgba(14, 165, 233, 0.35)" : "rgba(56, 189, 248, 0.32)";
      ctx.setLineDash([2, 3]);
      for (let i = from; i <= to; i++) {
        if (rows[i]?.sessionReset) {
          const x = xAxis.convertToPixel(i);
          ctx.beginPath();
          ctx.moveTo(x, 4);
          ctx.lineTo(x, bounding.height - 4);
          ctx.stroke();
        }
      }
      ctx.setLineDash([]);

      if (styleMode === "candles") {
        const bw = Math.max(2, Math.min(12, barStep * 0.62));
        for (let i = from; i <= to; i++) {
          const r = rows[i];
          if (!r || typeof r.cvdOpen !== "number" || typeof r.cvdClose !== "number") continue;
          const x = xAxis.convertToPixel(i);
          const yO = toY(r.cvdOpen);
          const yC = toY(r.cvdClose);
          const top = Math.min(yO, yC);
          const h = Math.max(1.5, Math.abs(yC - yO));
          ctx.fillStyle = r.cvdClose >= r.cvdOpen ? "#10b981" : "#f43f5e";
          ctx.fillRect(x - bw / 2, top, bw, h);
        }
      } else {
        ctx.strokeStyle = isLight ? "#0284c7" : "#38bdf8";
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        let started = false;
        for (let i = from; i <= to; i++) {
          const r = rows[i];
          if (!r || typeof r.cvdClose !== "number") continue;
          const x = xAxis.convertToPixel(i);
          const y = toY(r.cvdClose);
          if (!started || r.sessionReset) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        ctx.stroke();
      }

      // Divergence markers (no shadowBlur)
      if (ext?.showDivergence !== false) {
        for (let i = from; i <= to; i++) {
          const r = rows[i];
          if (!r?.divergence || typeof r.cvdClose !== "number") continue;
          const x = xAxis.convertToPixel(i);
          const y = toY(r.cvdClose);
          ctx.beginPath();
          if (r.divergence === "bullish") {
            ctx.fillStyle = "#10b981";
            ctx.moveTo(x, y + 4);
            ctx.lineTo(x - 4, y + 11);
            ctx.lineTo(x + 4, y + 11);
          } else {
            ctx.fillStyle = "#f43f5e";
            ctx.moveTo(x, y - 4);
            ctx.lineTo(x - 4, y - 11);
            ctx.lineTo(x + 4, y - 11);
          }
          ctx.closePath();
          ctx.fill();
        }
      }

      ctx.restore();
      return true;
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

  // True Multi-Layer 60fps Liquid Glass Candlesticks (zero shadowBlur, preserves custom barcolor)
  kc.registerIndicator({
    name: "MX_GLASS_CANDLES",
    shortName: "",
    series: "price",
    calcParams: [],
    figures: [],
    createTooltipDataSource: () => ({ name: "", calcParamsText: "", features: [], legends: [] }),
    calc: (dataList) =>
      dataList.map((d) => ({
        timestamp: d.timestamp,
        open: d.open,
        high: d.high,
        low: d.low,
        close: d.close,
      })),
    draw: ({ ctx, chart, indicator, bounding, xAxis, yAxis }) => {
      const dataList = chart.getDataList();
      if (!dataList.length) return true;
      const range = chart.getVisibleRange();
      const from = Math.max(0, Math.floor(range.from));
      const to = Math.min(dataList.length - 1, Math.ceil(range.to));
      if (to < from) return true;

      const ext = (indicator.extendData ?? {}) as {
        theme?: "dark" | "light";
        upColor?: string | null;
        downColor?: string | null;
        paintBars?: PaintBarResult[];
      };
      const isLight = ext.theme === "light";
      const customUp = ext.upColor || null;
      const customDown = ext.downColor || null;
      const paintByTs =
        ext.paintBars && ext.paintBars.length > 0
          ? new Map<number, string>(ext.paintBars.map((p) => [p.time, p.color]))
          : null;

      const barStep =
        to > from
          ? Math.max(2, Math.abs(xAxis.convertToPixel(from + 1) - xAxis.convertToPixel(from)))
          : 8;
      const bodyW = Math.max(2, Math.min(22, Math.floor(barStep * 0.68)));
      const halfW = bodyW / 2;

      const bullTopDefault = isLight ? "rgba(5, 150, 105, 0.72)" : "rgba(52, 211, 153, 0.56)";
      const bullBotDefault = isLight ? "rgba(5, 150, 105, 0.24)" : "rgba(16, 185, 129, 0.16)";
      const bullRimDefault = isLight ? "#059669" : "#34D399";
      const bearTopDefault = isLight ? "rgba(225, 29, 72, 0.70)" : "rgba(251, 113, 133, 0.54)";
      const bearBotDefault = isLight ? "rgba(225, 29, 72, 0.22)" : "rgba(244, 63, 94, 0.15)";
      const bearRimDefault = isLight ? "#E11D48" : "#FB7185";
      const dojiColor = isLight ? "rgba(71, 85, 105, 0.85)" : "rgba(226, 232, 240, 0.88)";

      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      for (let i = from; i <= to; i++) {
        const bar = dataList[i];
        if (!bar) continue;
        const x = Math.round(xAxis.convertToPixel(i)) + 0.5;
        const yHi = yAxis.convertToPixel(bar.high);
        const yLo = yAxis.convertToPixel(bar.low);
        const yOp = yAxis.convertToPixel(bar.open);
        const yCl = yAxis.convertToPixel(bar.close);
        const isDoji = Math.abs(bar.close - bar.open) <= Math.max(1e-12, (bar.high - bar.low) * 0.004);
        const isBull = bar.close >= bar.open;
        const overrideColor = paintByTs?.get(bar.timestamp) ?? null;

        let gradTop: string;
        let gradBot: string;
        let rimColor: string;
        let reflectionAlpha: number;

        if (overrideColor) {
          gradTop = hexToRgba(overrideColor, isLight ? 0.68 : 0.56);
          gradBot = hexToRgba(overrideColor, isLight ? 0.22 : 0.16);
          rimColor = overrideColor;
          reflectionAlpha = isLight ? 0.42 : 0.28;
        } else if (isBull) {
          gradTop = customUp ? hexToRgba(customUp, isLight ? 0.70 : 0.56) : bullTopDefault;
          gradBot = customUp ? hexToRgba(customUp, isLight ? 0.24 : 0.16) : bullBotDefault;
          rimColor = customUp || bullRimDefault;
          reflectionAlpha = isLight ? 0.42 : 0.30;
        } else {
          gradTop = customDown ? hexToRgba(customDown, isLight ? 0.68 : 0.54) : bearTopDefault;
          gradBot = customDown ? hexToRgba(customDown, isLight ? 0.22 : 0.15) : bearBotDefault;
          rimColor = customDown || bearRimDefault;
          reflectionAlpha = isLight ? 0.36 : 0.24;
        }

        // Crisp 1px wick
        ctx.strokeStyle = isDoji && !overrideColor ? dojiColor : rimColor;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, yHi);
        ctx.lineTo(x, yLo);
        ctx.stroke();

        const bx = Math.round(x - halfW);
        const topY = Math.min(yOp, yCl);
        const rawH = Math.abs(yCl - yOp);

        if (isDoji && !overrideColor && rawH < 1.5) {
          ctx.fillStyle = dojiColor;
          ctx.fillRect(bx, Math.round(topY), bodyW, 1.5);
          continue;
        }

        const bh = Math.max(1.5, rawH);
        const grad = ctx.createLinearGradient(0, topY, 0, topY + bh);
        grad.addColorStop(0, gradTop);
        grad.addColorStop(1, gradBot);
        ctx.fillStyle = grad;
        ctx.fillRect(bx, topY, bodyW, bh);

        // Crisp 1px bright rim border
        ctx.strokeStyle = rimColor;
        ctx.lineWidth = 1;
        ctx.strokeRect(bx + 0.5, Math.round(topY) + 0.5, Math.max(1, bodyW - 1), Math.max(1, bh - 1));

        // Subtle 1px inner top glass reflection on bodies >= 4px tall
        if (bh >= 4 && bodyW >= 4) {
          ctx.fillStyle = `rgba(255, 255, 255, ${reflectionAlpha})`;
          ctx.fillRect(bx + 1, Math.round(topY) + 1, Math.max(1, bodyW - 2), 1);
        }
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
    glassCandles?: boolean;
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
                  : Math.abs(rawVal) >= 0.001
                    ? rawVal.toFixed(5)
                    : Math.abs(rawVal) >= 1e-8
                      ? rawVal.toFixed(10).replace(/\.?0+$/, "")
                      : rawVal.toPrecision(5)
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
      const rawBarStep =
        to > from
          ? Math.abs(xAxis.convertToPixel(from + 1) - xAxis.convertToPixel(from))
          : 8;
      const barStep = Number.isFinite(rawBarStep) && rawBarStep > 0 ? Math.max(2, rawBarStep) : 8;

      const extTs = ext?.timestamps;
      const tsIndexMap =
        Array.isArray(extTs) && extTs.length > 0
          ? new Map<number, number>(extTs.map((t, i) => [t, i]))
          : null;
      const dataTsMap = new Map<number, number>(dataList.map((d, i) => [d.timestamp, i]));
      const stepGaps: number[] = [];
      const gapStart = Math.max(1, dataList.length - 50);
      for (let gi = gapStart; gi < dataList.length; gi++) {
        const g = dataList[gi].timestamp - dataList[gi - 1].timestamp;
        if (Number.isFinite(g) && g > 0) stepGaps.push(g);
      }
      stepGaps.sort((a, b) => a - b);
      const stepMs = stepGaps.length > 0 ? Math.max(1000, stepGaps[stepGaps.length >> 1]) : 60_000;

      const resolveBarX = (barTime: number, barIdxHint?: number): number => {
        if (typeof barTime === "number" && Number.isFinite(barTime)) {
          const exactIdx = dataTsMap.get(barTime);
          if (exactIdx !== undefined) return xAxis.convertToPixel(exactIdx);
        }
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
        if (typeof barTime === "number" && Number.isFinite(barTime)) {
          return (
            xAxis.convertToPixel(dataList.length - 1) +
            ((barTime - dataList[dataList.length - 1].timestamp) / stepMs) * barStep
          );
        }
        return Number.NaN;
      };

      ctx.save();
      ctx.beginPath();
      ctx.rect(bounding.left, bounding.top, bounding.width, bounding.height);
      ctx.clip();

      // 1. Paint bars highlight (only on main price pane + candle/OHLC modes)
      const isPricePane = (indicator as any).paneId === "candle_pane" || !indicator.paneId || indicator.paneId === "candle_pane";
      const candleStyleType = String((chart.getStyles?.() as any)?.candle?.type ?? "candle_solid");
      const canPaintCandleBars =
        isPricePane && !ext?.glassCandles && candleStyleType !== "area" && candleStyleType !== "line";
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

      // 2. Horizontal levels with collision-staggered labels clamped clear of Buy/Sell & zoom pills
      if (ext?.levels?.length) {
        const minLabelY = bounding.top + 58;
        const maxLabelY = bounding.top + bounding.height - 60;
        const placedLevelYs: number[] = [];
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
            let labelY = Math.max(minLabelY, Math.min(maxLabelY, y - 3));
            for (const py of placedLevelYs) {
              if (Math.abs(labelY - py) < 14) {
                labelY = Math.min(maxLabelY, py + 15);
              }
            }
            placedLevelYs.push(labelY);
            ctx.fillText(lv.name, bounding.left + bounding.width - 8, labelY);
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
        try {
          ctx.strokeStyle = obj.color || "#3b82f6";
          ctx.lineWidth = Math.max(1, obj.width || 1);
          applyDashPattern(ctx, obj.style);

          if (obj.type === "line") {
            const x1 = resolveBarX(obj.t1, obj.x1);
            const y1 = yAxis.convertToPixel(obj.y1);
            const x2 = resolveBarX(obj.t2, obj.x2);
            const y2 = yAxis.convertToPixel(obj.y2);
            if (!Number.isFinite(x1) || !Number.isFinite(y1) || !Number.isFinite(x2) || !Number.isFinite(y2)) continue;
            const [lx1, ly1, lx2, ly2] = extendLineToBounds(
              x1,
              y1,
              x2,
              y2,
              bounding.left,
              rightEdge,
              obj.extend
            );
            if (!Number.isFinite(lx1) || !Number.isFinite(ly1) || !Number.isFinite(lx2) || !Number.isFinite(ly2)) continue;
            ctx.beginPath();
            ctx.moveTo(lx1, ly1);
            ctx.lineTo(lx2, ly2);
            ctx.stroke();
          } else if (obj.type === "box") {
            const px1 = resolveBarX(obj.t1, obj.x1);
            const py1 = yAxis.convertToPixel(obj.y1);
            const px2 = resolveBarX(obj.t2, obj.x2);
            const py2 = yAxis.convertToPixel(obj.y2);
            if (!Number.isFinite(px1) || !Number.isFinite(py1) || !Number.isFinite(px2) || !Number.isFinite(py2)) continue;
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
            if (!Number.isFinite(vx)) continue;
            ctx.beginPath();
            ctx.moveTo(vx, bounding.top);
            ctx.lineTo(vx, bottomEdge);
            ctx.stroke();
            if (obj.text) {
              ctx.font = "10px monospace";
              ctx.fillStyle = obj.color || "#e5e7eb";
              ctx.textAlign = "left";
              ctx.textBaseline = "top";
              ctx.fillText(obj.text, vx + 4, Math.max(bounding.top + 58, bounding.top + 4));
            }
          } else if (obj.type === "hline") {
            const hy = yAxis.convertToPixel(obj.y1);
            if (!Number.isFinite(hy)) continue;
            if (hy >= bounding.top - 12 && hy <= bottomEdge + 12) {
              const rawStartX = obj.extend === "right" ? resolveBarX(obj.t1, obj.x1) : bounding.left;
              const startX = Number.isFinite(rawStartX) ? Math.max(bounding.left, rawStartX) : bounding.left;
              ctx.beginPath();
              ctx.moveTo(startX, hy);
              ctx.lineTo(rightEdge, hy);
              ctx.stroke();
              if (obj.text) {
                ctx.font = "10px monospace";
                ctx.fillStyle = obj.color || "#e5e7eb";
                ctx.textAlign = "right";
                ctx.textBaseline = "bottom";
                const clampedHy = Math.max(bounding.top + 58, Math.min(bottomEdge - 60, hy - 3));
                ctx.fillText(obj.text, rightEdge - 8, clampedHy);
              }
            }
          } else if (obj.type === "circle") {
            const cx = resolveBarX(obj.t1, obj.x1);
            const cy = yAxis.convertToPixel(obj.y1);
            const edgeX = resolveBarX(obj.t2, obj.x2);
            const edgeY = yAxis.convertToPixel(obj.y2);
            if (!Number.isFinite(cx) || !Number.isFinite(cy) || !Number.isFinite(edgeX) || !Number.isFinite(edgeY)) continue;
            const radius = Math.max(3, Math.hypot(edgeX - cx, edgeY - cy));
            if (!Number.isFinite(radius)) continue;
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
            if (!Number.isFinite(lx) || !Number.isFinite(ly)) continue;
            const fPx = fontPxForLabelSize(obj.size);
            ctx.font = `600 ${fPx}px sans-serif`;
            const tw = ctx.measureText(obj.text).width;
            const padX = 6;
            const padY = 3;
            const boxW = tw + padX * 2;
            const boxH = fPx + padY * 2;
            const offsetY = obj.where === "above" ? -boxH / 2 - 8 : obj.where === "below" ? boxH / 2 + 8 : 0;
            const cy = Math.max(
              bounding.top + 58 + boxH / 2,
              Math.min(bottomEdge - 60 - boxH / 2, ly + offsetY)
            );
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
        } catch {
          // isolate individual malformed drawing primitives without breaking remaining drawings
        } finally {
          ctx.restore();
        }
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
      const ext = indicator.extendData as
        | { sessionMode?: "split" | "merged" }
        | undefined;
      return computeTpoSeries(dataList, bins, {
        sessionMode: ext?.sessionMode === "merged" ? "merged" : "split",
      });
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis }) => {
      const range = chart.getVisibleRange();
      const rows = (indicator.result ?? []) as TpoSessionRow[];
      const from = Math.max(0, range.from);
      const to = Math.min(rows.length - 1, range.to);
      const barStep = to > from ? Math.abs(xAxis.convertToPixel(from + 1) - xAxis.convertToPixel(from)) : 8;
      if (barStep < 3) return false;

      const ext = indicator.extendData as
        | {
            showIB?: boolean;
            showSinglePrints?: boolean;
            showPoorExtremes?: boolean;
            theme?: "dark" | "light";
          }
        | undefined;
      const showIB = ext?.showIB !== false;
      const showSinglePrints = ext?.showSinglePrints !== false;
      const showPoorExtremes = ext?.showPoorExtremes !== false;
      const isLight = ext?.theme === "light";

      ctx.save();
      ctx.font = "bold 8px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      for (let i = from; i <= to; i++) {
        const r = rows[i];
        if (!r?.isSessionStart || !r.lettersByBin) continue;
        const startX = xAxis.convertToPixel(i);
        const endIdx = typeof r.sessionEndIdx === "number" ? Math.min(rows.length - 1, r.sessionEndIdx) : i + 6;
        const rawSpan = Math.abs(xAxis.convertToPixel(endIdx) - startX);
        const sessWidth = Math.max(24, rawSpan > 0 ? rawSpan : barStep * 6);
        const yVah = yAxis.convertToPixel(r.vah);
        const yVal = yAxis.convertToPixel(r.val);

        // Value Area shaded box (no shadowBlur)
        ctx.fillStyle = isLight
          ? "rgba(37, 99, 235, 0.08)"
          : "rgba(59, 130, 246, 0.09)";
        ctx.fillRect(startX, Math.min(yVah, yVal), sessWidth, Math.abs(yVal - yVah));

        // Single Print bands (amber)
        if (showSinglePrints && r.singlePrints?.length) {
          for (const sp of r.singlePrints) {
            const yTop = yAxis.convertToPixel(sp.highPrice);
            const yBot = yAxis.convertToPixel(sp.lowPrice);
            ctx.fillStyle = isLight
              ? "rgba(217, 119, 6, 0.16)"
              : "rgba(245, 158, 11, 0.16)";
            ctx.fillRect(startX, Math.min(yTop, yBot), sessWidth, Math.max(2, Math.abs(yBot - yTop)));
            if (barStep >= 5) {
              ctx.fillStyle = isLight ? "#b45309" : "#fbbf24";
              ctx.fillText("SP", startX + Math.max(18, sessWidth - 18), (yTop + yBot) / 2);
            }
          }
        }

        // Initial Balance (IB) vertical cyan bracket (first 60m)
        if (showIB && Number.isFinite(r.ibHigh) && Number.isFinite(r.ibLow)) {
          const yIbH = yAxis.convertToPixel(r.ibHigh);
          const yIbL = yAxis.convertToPixel(r.ibLow);
          const ibColor = isLight ? "#0284c7" : "#38bdf8";
          ctx.strokeStyle = ibColor;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.moveTo(startX, yIbH);
          ctx.lineTo(startX, yIbL);
          ctx.moveTo(startX, yIbH);
          ctx.lineTo(startX + 5, yIbH);
          ctx.moveTo(startX, yIbL);
          ctx.lineTo(startX + 5, yIbL);
          ctx.stroke();
          ctx.fillStyle = ibColor;
          ctx.fillText("IB", startX + 2, yIbH - 6);
        }

        // Poor High / Poor Low markers
        if (showPoorExtremes) {
          const topBin = r.lettersByBin[r.lettersByBin.length - 1];
          const botBin = r.lettersByBin[0];
          const sessHighPx = topBin ? yAxis.convertToPixel(topBin.highPrice) : yVah;
          const sessLowPx = botBin ? yAxis.convertToPixel(botBin.lowPrice) : yVal;
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          if (r.poorHigh) {
            const phColor = isLight ? "#e11d48" : "#f43f5e";
            ctx.strokeStyle = phColor;
            ctx.beginPath();
            ctx.moveTo(startX, sessHighPx);
            ctx.lineTo(startX + sessWidth, sessHighPx);
            ctx.stroke();
            ctx.fillStyle = phColor;
            ctx.fillText("PH", startX + 2, sessHighPx - 6);
          }
          if (r.poorLow) {
            const plColor = isLight ? "#059669" : "#10b981";
            ctx.strokeStyle = plColor;
            ctx.beginPath();
            ctx.moveTo(startX, sessLowPx);
            ctx.lineTo(startX + sessWidth, sessLowPx);
            ctx.stroke();
            ctx.fillStyle = plColor;
            ctx.fillText("PL", startX + 2, sessLowPx + 7);
          }
          ctx.setLineDash([]);
        }

        // TPO letter rows
        if (barStep >= 5) {
          for (const bin of r.lettersByBin) {
            if (!bin.letters) continue;
            const py = yAxis.convertToPixel(bin.priceMid);
            ctx.fillStyle =
              Math.abs(bin.priceMid - r.poc) < 1e-6
                ? isLight ? "#b45309" : "#f59e0b"
                : bin.isSinglePrint
                  ? isLight ? "#d97706" : "#fbbf24"
                  : isLight ? "rgba(51, 65, 85, 0.78)" : "rgba(148, 163, 184, 0.72)";
            ctx.fillText(bin.letters.slice(0, 12), startX + 4, py);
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

  type FootprintBarExtData = {
    realBars?: ReadonlyMap<number, FootprintBar> | Record<string, FootprintBar>;
    getRealBars?: () => ReadonlyMap<number, FootprintBar> | Record<string, FootprintBar> | undefined | null;
    intervalMs?: number;
    displayMode?: FootprintDisplayMode;
    isCryptoRealFeed?: boolean;
    isArabic?: boolean;
    theme?: "dark" | "light";
    streamVersion?: number;
  };

  type BubbleExtData = {
    clusters?: VolumeBubbleCluster[];
    getClusters?: () => VolumeBubbleCluster[] | undefined | null;
    intervalMs?: number;
    isCryptoRealFeed?: boolean;
    isArabic?: boolean;
    theme?: "dark" | "light";
    streamVersion?: number;
  };

  const resolveFootprintSource = (
    ext?: FootprintBarExtData
  ): ReadonlyMap<number, FootprintBar> | Record<string, FootprintBar> | undefined => {
    const raw = ext?.getRealBars ? ext.getRealBars() : ext?.realBars;
    return raw ?? undefined;
  };

  const getFootprintBarCount = (
    src?: ReadonlyMap<number, FootprintBar> | Record<string, FootprintBar>
  ): number => {
    if (!src) return 0;
    if (src instanceof Map) return src.size;
    if (typeof (src as ReadonlyMap<number, FootprintBar>).size === "number") {
      return (src as ReadonlyMap<number, FootprintBar>).size;
    }
    return Object.keys(src).length;
  };

  const lookupFootprintBar = (
    src: ReadonlyMap<number, FootprintBar> | Record<string, FootprintBar> | undefined,
    timestamp: number,
    intervalMs?: number
  ): FootprintBar | undefined => {
    if (!src) return undefined;
    const alignedTs =
      intervalMs && Number.isFinite(intervalMs) && intervalMs > 0
        ? alignToBarTimestamp(timestamp, intervalMs)
        : timestamp;
    if (typeof (src as ReadonlyMap<number, FootprintBar>).get === "function") {
      const m = src as ReadonlyMap<number, FootprintBar>;
      return m.get(timestamp) ?? (alignedTs !== timestamp ? m.get(alignedTs) : undefined);
    }
    const rec = src as Record<string, FootprintBar>;
    return rec[String(timestamp)] ?? (alignedTs !== timestamp ? rec[String(alignedTs)] : undefined);
  };

  const resolveBubbleClusters = (ext?: BubbleExtData): VolumeBubbleCluster[] => {
    const raw = ext?.getClusters ? ext.getClusters() : ext?.clusters;
    return Array.isArray(raw) ? raw : [];
  };

  kc.registerIndicator({
    name: "MX_FOOTPRINT",
    shortName: "FP",
    series: "price",
    zLevel: 10,
    calcParams: [3, 3],
    figures: [],
    createTooltipDataSource: ({ indicator, crosshair }) => {
      const ext = indicator.extendData as FootprintBarExtData | undefined;
      const isAr = Boolean(ext?.isArabic);
      if (ext?.isCryptoRealFeed === false) {
        return {
          name: "FP",
          calcParamsText: "",
          features: [],
          legends: [
            {
              title: { text: "", color: "#f59e0b" },
              value: {
                text: isAr ? CRYPTO_ONLY_BADGE_AR : CRYPTO_ONLY_BADGE_EN,
                color: "#f59e0b",
              },
            },
          ],
        };
      }
      const rows = (indicator.result ?? []) as Array<{ ts?: number; totalVol?: number; delta?: number; pocPrice?: number }>;
      const idx =
        typeof crosshair.dataIndex === "number" && crosshair.dataIndex >= 0
          ? crosshair.dataIndex
          : rows.length - 1;
      const r = rows[idx];
      const realBars = resolveFootprintSource(ext);
      const bar = r?.ts !== undefined ? lookupFootprintBar(realBars, r.ts, ext?.intervalMs) : undefined;
      const liveCount = getFootprintBarCount(realBars);
      const fmt = (v: number) =>
        Math.abs(v) >= 1_000_000
          ? `${(v / 1_000_000).toFixed(2)}M`
          : Math.abs(v) >= 1_000
            ? `${(v / 1_000).toFixed(1)}K`
            : v.toFixed(2);
      if (!bar) {
        return {
          name: "FP",
          calcParamsText: "",
          features: [],
          legends: [
            {
              title: { text: isAr ? "صفقات حية: " : "Live Ticks: ", color: "#94a3b8" },
              value: {
                text: isAr ? `${liveCount} شمعة` : `${liveCount} bars`,
                color: "#38bdf8",
              },
            },
          ],
        };
      }
      return {
        name: "FP",
        calcParamsText: "",
        features: [],
        legends: [
          {
            title: { text: isAr ? "الحجم: " : "Vol: ", color: "#94a3b8" },
            value: { text: fmt(bar.totalVol), color: "#cbd5e1" },
          },
          {
            title: { text: isAr ? "دلتا: " : "Δ: ", color: "#94a3b8" },
            value: {
              text: `${bar.delta >= 0 ? "+" : ""}${fmt(bar.delta)}`,
              color: bar.delta >= 0 ? "#10b981" : "#f43f5e",
            },
          },
          {
            title: { text: "POC: ", color: "#f59e0b" },
            value: { text: formatAIPricePlain(bar.pocPrice), color: "#f59e0b" },
          },
          {
            title: { text: isAr ? "صفقات: " : "Trades: ", color: "#94a3b8" },
            value: { text: String(bar.tradesCount), color: "#94a3b8" },
          },
        ],
      };
    },
    calc: (dataList, indicator) => {
      const ext = indicator.extendData as FootprintBarExtData | undefined;
      if (ext?.isCryptoRealFeed === false) {
        return dataList.map(() => ({}));
      }
      const realBars = resolveFootprintSource(ext);
      return dataList.map((d) => {
        const fp = lookupFootprintBar(realBars, d.timestamp, ext?.intervalMs);
        if (!fp || !fp.isRealTickData) return { ts: d.timestamp };
        return {
          ts: d.timestamp,
          totalVol: fp.totalVol,
          delta: fp.delta,
          pocPrice: fp.pocPrice,
        };
      });
    },
    draw: ({ ctx, chart, indicator, xAxis, yAxis, bounding }) => {
      const ext = indicator.extendData as FootprintBarExtData | undefined;
      const isAr = Boolean(ext?.isArabic);
      const isLight = ext?.theme === "light";

      // Non-crypto: strictly ZERO synthetic footprints — render bilingual badge
      if (ext?.isCryptoRealFeed === false) {
        ctx.save();
        const badgeText = isAr ? CRYPTO_ONLY_BADGE_AR : CRYPTO_ONLY_BADGE_EN;
        ctx.font = '600 11px "IBM Plex Sans Arabic", "IBM Plex Mono", sans-serif';
        const tw = ctx.measureText(badgeText).width;
        const pw = tw + 20;
        const ph = 24;
        const px = Math.max(10, bounding.width - pw - 12);
        const py = 12;
        ctx.fillStyle = isLight ? "rgba(245, 158, 11, 0.14)" : "rgba(245, 158, 11, 0.16)";
        ctx.strokeStyle = isLight ? "rgba(217, 119, 6, 0.45)" : "rgba(251, 191, 36, 0.45)";
        ctx.lineWidth = 1;
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeRect(px, py, pw, ph);
        ctx.fillStyle = isLight ? "#b45309" : "#fbbf24";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(badgeText, px + pw / 2, py + ph / 2);
        ctx.restore();
        return true;
      }

      const realBars = resolveFootprintSource(ext);
      if (getFootprintBarCount(realBars) === 0) return true;

      const range = chart.getVisibleRange();
      const dataList = chart.getDataList();
      const from = Math.max(0, Math.floor(range.from));
      const to = Math.min(dataList.length - 1, Math.ceil(range.to));
      if (to < from) return true;

      const barStepPx =
        to > from
          ? Math.abs(xAxis.convertToPixel(from + 1) - xAxis.convertToPixel(from))
          : 48;
      const showFullText = shouldRenderFootprintText(barStepPx);
      const displayMode = ext?.displayMode ?? "bid_ask";

      const compactVol = (v: number) => {
        const abs = Math.abs(v);
        if (abs >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
        if (abs >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
        if (abs >= 10) return v.toFixed(0);
        if (abs >= 1) return v.toFixed(1);
        return v.toFixed(2);
      };

      ctx.save();
      for (let i = from; i <= to; i++) {
        const bar = dataList[i];
        if (!bar) continue;
        const fp = lookupFootprintBar(realBars, bar.timestamp, ext?.intervalMs);
        if (!fp || !fp.isRealTickData || fp.buckets.length === 0) continue;

        const x = xAxis.convertToPixel(i);
        const maxBucketVol = fp.buckets.reduce((m, b) => Math.max(m, b.totalVol), 1e-9);
        const maxBucketAvgSize =
          displayMode === "avg_size"
            ? fp.buckets.reduce((m, b) => Math.max(m, computeBucketAvgSize(b)), 1e-9)
            : 1e-9;
        const cellW = showFullText
          ? Math.max(36, Math.min(86, barStepPx - 4))
          : Math.max(6, Math.min(20, barStepPx * 0.78));

        // High-contrast backing behind full footprint matrix so opaque candle bodies
        // never obscure Bid × Ask text, POC outlines, or stacked imbalance markers.
        if (showFullText) {
          const minPrice = fp.buckets[0].priceLevel;
          const maxPrice = fp.buckets[fp.buckets.length - 1].priceLevel + fp.tickStep;
          const yLow = yAxis.convertToPixel(minPrice);
          const yHigh = yAxis.convertToPixel(maxPrice);
          const backTop = Math.min(yLow, yHigh);
          const backH = Math.max(4, Math.abs(yLow - yHigh));
          ctx.fillStyle = isLight ? "rgba(248, 250, 252, 0.90)" : "rgba(11, 14, 24, 0.84)";
          ctx.fillRect(x - cellW / 2, backTop, cellW, backH);
          ctx.strokeStyle = isLight ? "rgba(15, 23, 42, 0.16)" : "rgba(148, 163, 184, 0.24)";
          ctx.lineWidth = 1;
          ctx.strokeRect(x - cellW / 2, backTop, cellW, backH);
          if (displayMode === "bid_ask") {
            ctx.beginPath();
            ctx.moveTo(x, backTop);
            ctx.lineTo(x, backTop + backH);
            ctx.stroke();
          }
        }

        // Draw stacked imbalance highlight bands
        for (const run of fp.stackedBuyRuns) {
          const yBot = yAxis.convertToPixel(run.startPrice);
          const yTop = yAxis.convertToPixel(run.endPrice + fp.tickStep);
          const ry = Math.min(yTop, yBot);
          const rh = Math.max(2, Math.abs(yBot - yTop));
          ctx.fillStyle = isLight ? "rgba(16, 185, 129, 0.28)" : "rgba(16, 185, 129, 0.30)";
          ctx.fillRect(x - cellW / 2 - 2, ry, cellW + 4, rh);
          ctx.fillStyle = "#10b981";
          ctx.fillRect(x + cellW / 2 + 1, ry, 2, rh);
        }
        for (const run of fp.stackedSellRuns) {
          const yBot = yAxis.convertToPixel(run.startPrice);
          const yTop = yAxis.convertToPixel(run.endPrice + fp.tickStep);
          const ry = Math.min(yTop, yBot);
          const rh = Math.max(2, Math.abs(yBot - yTop));
          ctx.fillStyle = isLight ? "rgba(244, 63, 94, 0.28)" : "rgba(244, 63, 94, 0.30)";
          ctx.fillRect(x - cellW / 2 - 2, ry, cellW + 4, rh);
          ctx.fillStyle = "#f43f5e";
          ctx.fillRect(x - cellW / 2 - 3, ry, 2, rh);
        }

        for (let lv = 0; lv < fp.buckets.length; lv++) {
          const b = fp.buckets[lv];
          const yBot = yAxis.convertToPixel(b.priceLevel);
          const yTop = yAxis.convertToPixel(b.priceLevel + fp.tickStep);
          const py = Math.min(yTop, yBot);
          const cellH = Math.max(3, Math.abs(yBot - yTop) - 0.5);
          const intensity = Math.max(0.22, Math.min(0.88, b.totalVol / maxBucketVol));
          const bucketAvgSize = displayMode === "avg_size" ? computeBucketAvgSize(b) : 0;
          const avgIntensity =
            displayMode === "avg_size"
              ? Math.max(0.15, Math.min(0.92, bucketAvgSize / maxBucketAvgSize))
              : 0;

          if (!showFullText) {
            // Compact LOD (< 36px): high-contrast heat bars + POC + stacked imbalance ticks
            ctx.fillStyle = isLight ? "rgba(248, 250, 252, 0.72)" : "rgba(11, 14, 24, 0.70)";
            ctx.fillRect(x - cellW / 2, py, cellW, cellH);
            if (displayMode === "avg_size") {
              ctx.fillStyle =
                avgIntensity >= 0.65
                  ? `rgba(245, 158, 11, ${(0.35 + avgIntensity * 0.55).toFixed(2)})`
                  : `rgba(139, 92, 246, ${(0.22 + avgIntensity * 0.58).toFixed(2)})`;
            } else if (b.isStackedImbalance) {
              ctx.fillStyle = b.imbalance === "buy" ? "rgba(16, 185, 129, 0.96)" : "rgba(244, 63, 94, 0.96)";
            } else if (b.delta >= 0) {
              ctx.fillStyle = `rgba(16, 185, 129, ${(0.25 + intensity * 0.65).toFixed(2)})`;
            } else {
              ctx.fillStyle = `rgba(244, 63, 94, ${(0.25 + intensity * 0.65).toFixed(2)})`;
            }
            ctx.fillRect(x - cellW / 2, py, cellW, cellH);
            if (b.isPoc) {
              ctx.strokeStyle = "#f59e0b";
              ctx.lineWidth = 2;
              ctx.beginPath();
              ctx.moveTo(x - cellW / 2 - 3, py + cellH / 2);
              ctx.lineTo(x + cellW / 2 + 3, py + cellH / 2);
              ctx.stroke();
            }
            continue;
          }

          // Full LOD (>= 36px)
          if (displayMode === "avg_size") {
            ctx.fillStyle =
              avgIntensity >= 0.65
                ? isLight
                  ? `rgba(217, 119, 6, ${(0.20 + avgIntensity * 0.36).toFixed(2)})`
                  : `rgba(245, 158, 11, ${(0.20 + avgIntensity * 0.40).toFixed(2)})`
                : isLight
                  ? `rgba(124, 58, 237, ${(0.14 + avgIntensity * 0.32).toFixed(2)})`
                  : `rgba(139, 92, 246, ${(0.16 + avgIntensity * 0.36).toFixed(2)})`;
          } else if (displayMode === "total") {
            ctx.fillStyle = isLight
              ? `rgba(14, 165, 233, ${(0.18 + intensity * 0.42).toFixed(2)})`
              : `rgba(56, 189, 248, ${(0.16 + intensity * 0.42).toFixed(2)})`;
          } else if (b.isStackedImbalance && b.imbalance === "buy") {
            ctx.fillStyle = "rgba(16, 185, 129, 0.42)";
          } else if (b.isStackedImbalance && b.imbalance === "sell") {
            ctx.fillStyle = "rgba(244, 63, 94, 0.42)";
          } else if (b.delta >= 0) {
            ctx.fillStyle = `rgba(16, 185, 129, ${(0.14 + intensity * 0.34).toFixed(2)})`;
          } else {
            ctx.fillStyle = `rgba(244, 63, 94, ${(0.14 + intensity * 0.34).toFixed(2)})`;
          }
          ctx.fillRect(x - cellW / 2, py, cellW, cellH);

          // POC gold outline
          if (b.isPoc) {
            ctx.strokeStyle = "#f59e0b";
            ctx.lineWidth = 1.6;
            ctx.strokeRect(x - cellW / 2 + 0.5, py + 0.5, Math.max(1, cellW - 1), Math.max(1, cellH - 1));
          }

          if (cellH >= 10) {
            ctx.font = '600 9.5px "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.textBaseline = "middle";
            const cy = py + cellH / 2;

            if (displayMode === "bid_ask") {
              ctx.textAlign = "right";
              ctx.fillStyle =
                b.imbalance === "sell"
                  ? isLight ? "#9f1239" : "#fecdd3"
                  : isLight ? "#be123c" : "#fda4af";
              ctx.fillText(compactVol(b.bidVol), x - 3, cy);

              ctx.textAlign = "left";
              ctx.fillStyle =
                b.imbalance === "buy"
                  ? isLight ? "#065f46" : "#a7f3d0"
                  : isLight ? "#047857" : "#6ee7b7";
              ctx.fillText(compactVol(b.askVol), x + 3, cy);
            } else if (displayMode === "delta") {
              ctx.textAlign = "center";
              ctx.fillStyle =
                b.delta >= 0
                  ? isLight ? "#065f46" : "#a7f3d0"
                  : isLight ? "#9f1239" : "#fecdd3";
              ctx.fillText(`${b.delta >= 0 ? "+" : ""}${compactVol(b.delta)}`, x, cy);
            } else if (displayMode === "avg_size") {
              ctx.textAlign = "center";
              ctx.fillStyle = isLight ? "#1e1b4b" : avgIntensity >= 0.65 ? "#fef3c7" : "#ede9fe";
              ctx.fillText(compactVol(bucketAvgSize), x, cy);
            } else {
              ctx.textAlign = "center";
              ctx.fillStyle = isLight ? "#0f172a" : "#f8fafc";
              ctx.fillText(compactVol(b.totalVol), x, cy);
            }
          }
        }

        // Unfinished auction markers (cyan tick at bar high / low)
        ctx.strokeStyle = "#38bdf8";
        ctx.lineWidth = 1.6;
        if (fp.unfinishedHigh) {
          const topBucket = fp.buckets[fp.buckets.length - 1];
          const hy = yAxis.convertToPixel(topBucket.priceLevel + fp.tickStep);
          ctx.beginPath();
          ctx.moveTo(x - cellW / 2, hy);
          ctx.lineTo(x + cellW / 2, hy);
          ctx.stroke();
        }
        if (fp.unfinishedLow) {
          const botBucket = fp.buckets[0];
          const ly = yAxis.convertToPixel(botBucket.priceLevel);
          ctx.beginPath();
          ctx.moveTo(x - cellW / 2, ly);
          ctx.lineTo(x + cellW / 2, ly);
          ctx.stroke();
        }
      }
      ctx.restore();
      return true;
    },
  });

  kc.registerIndicator({
    name: "MX_VOL_BUBBLES",
    shortName: "BUB",
    series: "price",
    zLevel: 12,
    calcParams: [5000, 22, 0.5],
    figures: [],
    createTooltipDataSource: ({ indicator }) => {
      const ext = indicator.extendData as BubbleExtData | undefined;
      const isAr = Boolean(ext?.isArabic);
      if (ext?.isCryptoRealFeed === false) {
        return {
          name: "BUB",
          calcParamsText: "",
          features: [],
          legends: [
            {
              title: { text: "", color: "#f59e0b" },
              value: {
                text: isAr ? CRYPTO_ONLY_BADGE_AR : CRYPTO_ONLY_BADGE_EN,
                color: "#f59e0b",
              },
            },
          ],
        };
      }
      const minUsd = Number(indicator.calcParams[0] ?? 5000);
      const count = resolveBubbleClusters(ext).filter((c) => c.notionalUsd >= minUsd).length;
      return {
        name: "BUB",
        calcParamsText: "",
        features: [],
        legends: [
          {
            title: { text: isAr ? "الفقاعات: " : "Bubbles: ", color: "#94a3b8" },
            value: { text: String(count), color: "#38bdf8" },
          },
          {
            title: { text: isAr ? "الحد: " : "Min: ", color: "#94a3b8" },
            value: { text: `$${(minUsd / 1000).toFixed(0)}k`, color: "#cbd5e1" },
          },
        ],
      };
    },
    calc: (dataList) => dataList.map(() => ({})),
    draw: ({ ctx, chart, indicator, xAxis, yAxis, bounding }) => {
      const ext = indicator.extendData as BubbleExtData | undefined;
      const isAr = Boolean(ext?.isArabic);
      const isLight = ext?.theme === "light";

      if (ext?.isCryptoRealFeed === false) {
        ctx.save();
        const badgeText = isAr ? CRYPTO_ONLY_BADGE_AR : CRYPTO_ONLY_BADGE_EN;
        ctx.font = '600 11px "IBM Plex Sans Arabic", "IBM Plex Mono", sans-serif';
        const tw = ctx.measureText(badgeText).width;
        const pw = tw + 20;
        const ph = 24;
        const px = Math.max(10, bounding.width - pw - 12);
        const py = 42;
        ctx.fillStyle = isLight ? "rgba(245, 158, 11, 0.14)" : "rgba(245, 158, 11, 0.16)";
        ctx.strokeStyle = isLight ? "rgba(217, 119, 6, 0.45)" : "rgba(251, 191, 36, 0.45)";
        ctx.lineWidth = 1;
        ctx.fillRect(px, py, pw, ph);
        ctx.strokeRect(px, py, pw, ph);
        ctx.fillStyle = isLight ? "#b45309" : "#fbbf24";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(badgeText, px + pw / 2, py + ph / 2);
        ctx.restore();
        return true;
      }

      const rawClusters = resolveBubbleClusters(ext);
      if (rawClusters.length === 0) return true;

      const minSizeUsd = Math.max(0, Number(indicator.calcParams[0] ?? 5000));
      const maxRadius = Math.max(8, Math.min(40, Number(indicator.calcParams[1] ?? 22)));
      const opacity = Math.max(0.15, Math.min(0.85, Number(indicator.calcParams[2] ?? 0.5)));
      const intervalMs = ext?.intervalMs;

      const range = chart.getVisibleRange();
      const dataList = chart.getDataList();
      const from = Math.max(0, Math.floor(range.from));
      const to = Math.min(dataList.length - 1, Math.ceil(range.to));
      if (to < from) return true;

      const tsToIndex = new Map<number, number>();
      for (let i = from; i <= to; i++) {
        const b = dataList[i];
        if (!b) continue;
        tsToIndex.set(b.timestamp, i);
        if (intervalMs && Number.isFinite(intervalMs) && intervalMs > 0) {
          tsToIndex.set(alignToBarTimestamp(b.timestamp, intervalMs), i);
        }
      }

      const visible: Array<{ cluster: VolumeBubbleCluster; idx: number }> = [];
      for (let i = 0; i < rawClusters.length; i++) {
        const c = rawClusters[i];
        if (c.notionalUsd < minSizeUsd) continue;
        const aligned =
          intervalMs && Number.isFinite(intervalMs) && intervalMs > 0
            ? alignToBarTimestamp(c.barTimestamp, intervalMs)
            : c.barTimestamp;
        const idx = tsToIndex.get(c.barTimestamp) ?? tsToIndex.get(aligned);
        if (idx !== undefined) {
          visible.push({ cluster: c, idx });
        }
      }
      if (visible.length === 0) return true;

      const maxNotional = visible.reduce((m, v) => Math.max(m, v.cluster.notionalUsd), 1e-9);
      const fmtUsd = (n: number) =>
        n >= 1_000_000 ? `$${(n / 1_000_000).toFixed(1)}M` : `$${(n / 1_000).toFixed(0)}k`;

      ctx.save();
      for (let i = 0; i < visible.length; i++) {
        const { cluster: c, idx } = visible[i];
        const x = xAxis.convertToPixel(idx);
        const y = yAxis.convertToPixel(c.priceLevel);
        const normIntensity = Math.max(0, Math.min(1, c.notionalUsd / maxNotional));
        const r = computeBubbleRadius(normIntensity, maxRadius);

        const isBuy = c.delta >= 0;
        ctx.fillStyle = isBuy
          ? `rgba(16, 185, 129, ${opacity.toFixed(2)})`
          : `rgba(244, 63, 94, ${opacity.toFixed(2)})`;
        ctx.strokeStyle = isBuy
          ? isLight ? "#059669" : "#34d399"
          : isLight ? "#e11d48" : "#fb7185";
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        if (r >= 13) {
          ctx.font = '600 9px "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, monospace';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = isLight ? "#0f172a" : "#f8fafc";
          ctx.fillText(fmtUsd(c.notionalUsd), x, y);
        }
      }
      ctx.restore();
      return true;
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


  registerCustomDrawingOverlays(kc);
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
    "volume-bubbles": "MX_VOL_BUBBLES",
    "tpo-profile": "MX_TPO",
    cvd: "MX_CVD",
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
    const ratio = Math.max(1.5, Math.min(10, Number(paramsMap?.imbalanceRatio ?? rawNumericParams[0] ?? 3)));
    const stackCount = Math.max(2, Math.min(6, Number(paramsMap?.stackCount ?? rawNumericParams[1] ?? 3)));
    return [ratio, stackCount];
  }
  if (defId === "volume-bubbles") {
    const minSizeUsd = Math.max(1000, Number(paramsMap?.minSizeUsd ?? rawNumericParams[0] ?? 5000));
    const maxRadius = Math.max(8, Math.min(40, Number(paramsMap?.maxRadius ?? rawNumericParams[1] ?? 22)));
    const opacity = Math.max(0.15, Math.min(0.85, Number(paramsMap?.opacity ?? rawNumericParams[2] ?? 0.5)));
    return [minSizeUsd, maxRadius, opacity];
  }
  if (defId === "tpo-profile") {
    const bins = Math.max(8, Math.min(48, Number(paramsMap?.bins ?? rawNumericParams[0] ?? 24)));
    return [bins];
  }
  if (defId === "cvd") {
    const lookback = Math.max(2, Math.min(15, Number(paramsMap?.pivotLookback ?? rawNumericParams[0] ?? 5)));
    return [lookback];
  }
  return rawNumericParams;
}
