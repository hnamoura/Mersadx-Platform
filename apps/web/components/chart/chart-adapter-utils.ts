import {
  formatAssetPrice,
  parseSymbolDescriptor,
  type Kline,
} from "@mersadx/shared";
import { resolveCanvasPalette, hexToRgbaString } from "@/lib/chart-visual";
import { createIndicatorTooltipFeatures } from "@/lib/chart-indicators";
import { marketFeedBus } from "@/lib/market-feed-bus";
import type { ChartType, ChartThemePreset, DrawingTool, SurfaceStyle, UiDensity } from "@/lib/store";

export const PRIMARY_CHART_ID = "mersadx-chart";

export function fnv1aHash(str: string): string {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export type KLineChartAdapterProps = {
  symbol: string;
  interval: string;
  chartType: ChartType;
  height?: number | string;
  width?: number | string;
  paneId?: string;
  paneIndex?: number;
  isPrimary?: boolean;
  isFocusedPane?: boolean;
  headerRight?: React.ReactNode;
  paneControls?: React.ReactNode;
  onChartReady?: (chart: any) => void;
};

export type CandleType =
  | "candle_solid"
  | "candle_stroke"
  | "candle_up_stroke"
  | "candle_down_stroke"
  | "ohlc"
  | "area";

export const CANDLE_TYPE_MAP: Record<ChartType, CandleType> = {
  candles: "candle_solid",
  "hollow-candles": "candle_stroke",
  "hollow-up": "candle_up_stroke",
  "hollow-down": "candle_down_stroke",
  ohlc: "ohlc",
  area: "area",
  line: "area",
  "line-markers": "area",
  "hlc-area": "area",
  columns: "area",
  "heikin-ashi": "candle_solid",
  "hollow-heikin": "candle_stroke",
  baseline: "area",
  "step-line": "area",
  "smooth-line": "area",
  "histogram-bar": "area",
  "range-bar": "candle_solid",
  "kagi-style": "area",
  "renko-style": "candle_solid",
  "line-break": "candle_up_stroke",
  "volume-candles": "area",
  "point-figure": "candle_solid",
};

export function hexToRgbaAlpha(hex: string, alpha: number): string {
  const clean = (hex || "#7c3aed").replace("#", "");
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  } else if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return `rgba(124, 58, 237, ${alpha})`;
}

export const TOOL_TO_OVERLAY: Partial<Record<DrawingTool, string>> = {
  trendline: "mxArrowSegment",
  "horizontal-line": "mxHorizontalLine",
  "vertical-line": "mxVerticalLine",
  "horizontal-ray": "mxRayArrow1pt",
  "vertical-ray": "mxRayArrow1pt",
  "cross-line": "mxCrossLine",
  "extended-line": "mxRayArrow2pt",
  "info-line": "mxInfoLine",
  "parallel-channel": "mxParallelChannel",
  "price-channel": "mxParallelChannel",
  "regression-channel": "mxRegressionChannel",
  "flat-channel": "rectZone",
  "disjoint-channel": "mxDisjointChannel",
  rectangle: "rectZone",
  circle: "mxCircle",
  ellipse: "mxEllipse",
  triangle: "mxTriangle",
  arc: "mxArc",
  "fib-retracement": "mxCustomFib",
  "fib-extension": "mxFibExtension",
  "fib-time": "mxFibTime",
  pitchfork: "mxPitchfork",
  "gann-box": "mxGannBox",
  "elliott-wave": "elliottWave",
  "elliott-abc": "elliottABC",
  "elliott-wxy": "elliottWXY",
  xabcd: "mxHarmonic",
  abcd: "mxABCD",
  "head-shoulders": "mxHeadShoulders",
  brush: "brush",
  highlighter: "mxHighlighter",
  text: "simpleAnnotation",
  callout: "mxCallout",
  "price-range": "priceRange",
  "date-range": "mxDateRange",
  "date-price-range": "mxDatePriceRange",
  "bars-pattern": "mxBarsPattern",
  "ghost-feed": "mxGhostFeed",
  "long-short": "longShortPosition",
  "anchored-vwap": "mxAnchoredVwap",
  "fixed-vp": "mxFixedVp",
  "gann-star": "mxGannStar",
  polyline: "mxPolyline",
  "rotated-rect": "mxRotatedRect",
  pin: "mxPin",
  emoji: "mxEmoji",
  "table-note": "mxTableNote",
  "image-overlay": "mxImage",
};


export const TWO_STEP_DRAG_TOOLS = new Set<DrawingTool>([
  "trendline",
  "extended-line",
  "info-line",
  "rectangle",
  "flat-channel",
  "circle",
  "ellipse",
  "fib-retracement",
  "price-range",
  "date-range",
  "date-price-range",
  "regression-channel",
  "bars-pattern",
  "ghost-feed",
  "gann-box",
  "gann-star",
  "fib-time",
  "fixed-vp",
]);

export function normalizeDrawingPoints(
  pts: Array<{ timestamp?: number; value: number; dataIndex?: number }>
): Array<{ timestamp: number; value: number; dataIndex?: number }> {
  return pts
    .filter((p) => p && Number.isFinite(Number(p.value)))
    .map((p) => {
      const ts = Number(p.timestamp);
      const val = Number(p.value);
      if (Number.isFinite(ts) && ts > 0) {
        return { timestamp: ts, value: val };
      }
      return {
        timestamp: 0,
        value: val,
        ...(typeof p.dataIndex === "number" && Number.isFinite(p.dataIndex)
          ? { dataIndex: p.dataIndex }
          : {}),
      };
    });
}

export function roundAssetValue(val: number, sym: string): number {
  const formatted = formatAssetPrice(val, sym).replace(/,/g, "");
  const parsed = Number(formatted);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : Number(val.toPrecision(6));
}

import { toRenko, toRangeBars, toLineBreak, toPointFigure } from "@/lib/chart-transforms";

export function toHeikinAshi(klines: Kline[]): Kline[] {
  const result: Kline[] = [];
  let prevHAOpen = 0;
  let prevHAClose = 0;

  klines.forEach((k, i) => {
    const haClose = (k.open + k.high + k.low + k.close) / 4;
    const haOpen = i === 0 ? (k.open + k.close) / 2 : (prevHAOpen + prevHAClose) / 2;
    const haHigh = Math.max(k.high, haOpen, haClose);
    const haLow = Math.min(k.low, haOpen, haClose);

    result.push({
      ...k,
      open: haOpen,
      high: haHigh,
      low: haLow,
      close: haClose,
    });

    prevHAOpen = haOpen;
    prevHAClose = haClose;
  });

  return result;
}

export function transformChartKlines(klines: Kline[], ct: ChartType, renkoBoxSize = 0): Kline[] {
  if (klines.length === 0) return klines;
  if (ct === "heikin-ashi" || ct === "hollow-heikin") {
    return toHeikinAshi(klines);
  }
  if (ct === "renko-style") return toRenko(klines, renkoBoxSize);
  if (ct === "range-bar") return toRangeBars(klines, renkoBoxSize);
  if (ct === "point-figure") return toPointFigure(klines, renkoBoxSize);
  if (ct === "line-break") return toLineBreak(klines, 3);
  return klines;
}

export function stepTransformedTick(
  existingRaw: Kline[],
  transformedTail: Kline[],
  rawTick: Kline,
  ct: ChartType,
  renkoBoxSize: number
): Kline {
  if (ct === "heikin-ashi" || ct === "hollow-heikin") {
    const lastT = transformedTail[transformedTail.length - 1];
    const prevT =
      lastT && lastT.openTime === rawTick.openTime
        ? transformedTail[transformedTail.length - 2]
        : lastT;
    const haClose = (rawTick.open + rawTick.high + rawTick.low + rawTick.close) / 4;
    const haOpen = prevT ? (prevT.open + prevT.close) / 2 : (rawTick.open + rawTick.close) / 2;
    const out: Kline = {
      ...rawTick,
      open: haOpen,
      high: Math.max(rawTick.high, haOpen, haClose),
      low: Math.min(rawTick.low, haOpen, haClose),
      close: haClose,
    };
    if (lastT && lastT.openTime === rawTick.openTime) transformedTail[transformedTail.length - 1] = out;
    else transformedTail.push(out);
    if (transformedTail.length > 8) transformedTail.shift();
    return out;
  }
  const tList = transformChartKlines(existingRaw.slice(-80), ct, renkoBoxSize);
  return tList[tList.length - 1] ?? rawTick;
}

export function isCryptoOrderflowSymbol(symbol: string): boolean {
  if (!symbol || !symbol.trim()) return false;
  const desc = parseSymbolDescriptor(symbol);
  return desc.sourceKind === "binance_spot" && !desc.isCryptoIndex;
}

export function toChartData(
  klines: Array<
    Kline & {
      hasRealOrderflow?: boolean;
      takerBuyVolume?: number;
      tradesCount?: number;
    }
  >,
  isCryptoRealFeed = true
) {
  return klines.map((k) => {
    const isReal = isCryptoRealFeed && k.hasRealOrderflow !== false;
    const rawTbv =
      typeof k.takerBuyVolume === "number" && Number.isFinite(k.takerBuyVolume)
        ? k.takerBuyVolume
        : typeof k.takerBuyBaseVolume === "number" && Number.isFinite(k.takerBuyBaseVolume)
          ? k.takerBuyBaseVolume
          : undefined;
    const rawTrades =
      typeof k.tradesCount === "number" && Number.isFinite(k.tradesCount)
        ? k.tradesCount
        : typeof k.trades === "number" && Number.isFinite(k.trades)
          ? k.trades
          : undefined;
    return {
      timestamp: k.openTime,
      open: k.open,
      high: k.high,
      low: k.low,
      close: k.close,
      volume: k.volume,
      ...(isReal && rawTbv !== undefined
        ? {
            takerBuyBaseVolume: rawTbv,
            takerBuyVolume: rawTbv,
          }
        : {}),
      ...(isReal && rawTrades !== undefined
        ? {
            tradesCount: rawTrades,
          }
        : {}),
    };
  });
}

export function connectWithBackoff(
  url: string,
  onMessage: (data: any) => void,
  onStatus: (status: "connected" | "reconnecting") => void
) {
  return marketFeedBus.subscribeKlineStream(url, onMessage, onStatus);
}

export const GLASS_CANDLE_CHART_TYPES = new Set<ChartType>([
  "candles",
  "heikin-ashi",
  "range-bar",
  "renko-style",
  "point-figure",
]);

export function isGlassCandleChartType(ct: ChartType): boolean {
  return GLASS_CANDLE_CHART_TYPES.has(ct);
}

export function buildChartStyles(
  chartType: ChartType,
  theme: "dark" | "light",
  legendVisible: boolean,
  gridVisible: boolean,
  candleUpColor?: string | null,
  candleDownColor?: string | null,
  gridStyle: "solid" | "dashed" = "solid",
  gridOpacity = 1,
  crosshairVisible = true,
  uiDensity: UiDensity = "comfortable",
  preset: ChartThemePreset = "default",
  surfaceStyle: SurfaceStyle = "glass",
  glassCandles = false
) {
  const palette = resolveCanvasPalette({
    theme,
    preset,
    surfaceStyle,
    gridOpacity,
    uiDensity,
    candleUpColor,
    candleDownColor,
  });
  const {
    textColor,
    strongText,
    lineColor,
    gridLineColor,
    crosshairLineColor,
    crosshairTextBg,
    crosshairTextBorder,
    bgSurface,
    bgSurface2,
    accentColor,
    upColor,
    downColor,
    yAxisWidth,
    canvasTextSize,
  } = palette;
  const bilingualFontFamily = '"IBM Plex Mono", "IBM Plex Sans Arabic", ui-monospace, sans-serif';
  const monoFontFamily = '"IBM Plex Mono", ui-monospace, monospace';

  return {
    grid: {
      show: gridVisible,
      horizontal: {
        show: gridVisible,
        style: gridStyle,
        dashedValue: [4, 4],
        color: gridLineColor,
      },
      vertical: {
        show: gridVisible,
        style: gridStyle,
        dashedValue: [4, 4],
        color: gridLineColor,
      },
    },
    candle: {
      type: CANDLE_TYPE_MAP[chartType],
      bar: (() => {
        const useTrueGlass = glassCandles && isGlassCandleChartType(chartType);
        const effUp = candleUpColor || (palette.isDark ? "#34D399" : "#059669");
        const effDown = candleDownColor || (palette.isDark ? "#FB7185" : "#E11D48");
        if (useTrueGlass) {
          // Native bars hidden transparently so MX_GLASS_CANDLES renders crisp multi-layer 60fps glass depth
          return {
            upColor: hexToRgbaString(effUp, 0),
            downColor: hexToRgbaString(effDown, 0),
            noChangeColor: "rgba(226, 232, 240, 0)",
            upBorderColor: hexToRgbaString(effUp, 0),
            downBorderColor: hexToRgbaString(effDown, 0),
            noChangeBorderColor: "rgba(226, 232, 240, 0)",
            upWickColor: hexToRgbaString(effUp, 0),
            downWickColor: hexToRgbaString(effDown, 0),
            noChangeWickColor: "rgba(226, 232, 240, 0)",
          };
        }
        return {
          upColor: glassCandles ? hexToRgbaString(effUp, 0.42) : upColor,
          downColor: glassCandles ? hexToRgbaString(effDown, 0.38) : downColor,
          noChangeColor: palette.isDark ? "rgba(226, 232, 240, 0.88)" : textColor,
          upBorderColor: glassCandles ? effUp : upColor,
          downBorderColor: glassCandles ? effDown : downColor,
          noChangeBorderColor: palette.isDark ? "rgba(226, 232, 240, 0.88)" : textColor,
          upWickColor: glassCandles ? effUp : upColor,
          downWickColor: glassCandles ? effDown : downColor,
          noChangeWickColor: palette.isDark ? "rgba(226, 232, 240, 0.88)" : textColor,
        };
      })(),
      area:
        chartType === "baseline" ||
        chartType === "step-line" ||
        chartType === "hlc-area" ||
        chartType === "columns" ||
        chartType === "histogram-bar" ||
        chartType === "kagi-style" ||
        chartType === "volume-candles"
          ? {
              lineSize: 0,
              lineColor: "transparent",
              value: "close",
              smooth: false,
              backgroundColor: [
                { offset: 0, color: "rgba(0, 0, 0, 0)" },
                { offset: 1, color: "rgba(0, 0, 0, 0)" },
              ],
              point: { show: false, color: accentColor, rippleColor: "transparent" },
            }
          : chartType === "line" || chartType === "line-markers" || chartType === "smooth-line"
          ? {
              lineSize: 2,
              lineColor: accentColor,
              value: "close",
              smooth: chartType === "smooth-line",
              backgroundColor: [
                { offset: 0, color: "rgba(124, 58, 237, 0)" },
                { offset: 1, color: "rgba(124, 58, 237, 0)" },
              ],
              point: {
                show: chartType === "line-markers",
                color: accentColor,
                rippleColor: "rgba(124, 58, 237, 0.25)",
              },
            }
          : {
              lineSize: 2,
              lineColor: accentColor,
              value: "close",
              smooth: false,
              backgroundColor: [
                { offset: 0, color: "rgba(124, 58, 237, 0.28)" },
                { offset: 1, color: "rgba(124, 58, 237, 0.02)" },
              ],
              point: { show: true, color: accentColor, rippleColor: "rgba(124, 58, 237, 0.25)" },
            },
      tooltip: {
        // Unified single-row OHLC Status Line header renders crisp OHLCV without overlapping wicks
        showRule: "none",
        title: { color: strongText, size: canvasTextSize, family: bilingualFontFamily },
        legend: { color: textColor, size: canvasTextSize, family: bilingualFontFamily },
        rect: {
          color: bgSurface,
          borderColor: lineColor,
        },
      },
      priceMark: {
        high: { color: textColor },
        low: { color: textColor },
        last: {
          upColor,
          downColor,
          noChangeColor: textColor,
          text: { color: "#ffffff", size: canvasTextSize },
        },
      },
    },
    indicator: {
      lastValueMark: {
        text: { color: "#ffffff", size: canvasTextSize },
      },
      tooltip: {
        // Show indicator values on crosshair follow so titles never triple-stack with the collapsible legend
        showRule: legendVisible ? "follow_cross" : "none",
        title: { color: strongText, size: canvasTextSize, family: bilingualFontFamily },
        legend: { color: textColor, size: canvasTextSize, family: bilingualFontFamily },
        features: createIndicatorTooltipFeatures({ textColor, accentColor, bgSurface2 }),
      },
    },
    xAxis: {
      axisLine: { color: lineColor },
      tickLine: { color: lineColor },
      tickText: { color: textColor, size: canvasTextSize, family: monoFontFamily },
    },
    yAxis: {
      size: yAxisWidth,
      axisLine: { color: lineColor },
      tickLine: { color: lineColor, size: 3 },
      tickText: {
        color: textColor,
        size: canvasTextSize,
        family: monoFontFamily,
        marginStart: 3,
        marginEnd: 4,
      },
    },
    separator: {
      color: lineColor,
      activeBackgroundColor: "rgba(124, 58, 237, 0.2)",
    },
    crosshair: {
      show: crosshairVisible,
      horizontal: {
        line: { color: crosshairLineColor },
        text: { backgroundColor: crosshairTextBg, color: strongText, borderColor: crosshairTextBorder, size: canvasTextSize, family: monoFontFamily },
      },
      vertical: {
        line: { color: crosshairLineColor },
        text: { backgroundColor: crosshairTextBg, color: strongText, borderColor: crosshairTextBorder, size: canvasTextSize, family: monoFontFamily },
      },
    },
    overlay: {
      point: {
        color: accentColor,
        borderColor: strongText,
        activeColor: accentColor,
        activeBorderColor: strongText,
      },
      line: { color: accentColor },
      rect: {
        color: "rgba(124, 58, 237, 0.14)",
        borderColor: accentColor,
      },
      polygon: {
        color: "rgba(124, 58, 237, 0.14)",
        borderColor: accentColor,
      },
      text: {
        color: strongText,
        backgroundColor: bgSurface2,
        borderColor: lineColor,
      },
    },
  };
}
