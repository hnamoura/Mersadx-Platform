"use client";

import * as React from "react";
import {
  fetchKlines,
  klineWsUrl,
  detectAssetClass,
  isDelayedSymbol,
  type Kline,
  type NonCryptoAssetClass,
} from "@mersadx/shared";
import { fetchMarketOhlcv, marketCandleToKline, toEpochMs } from "@/lib/market-data";
import { useChartStore, type ChartType, type DrawingTool } from "@/lib/store";
import { useLocale } from "@/lib/locale";
import {
  ensureCustomChartRegistrations,
  resolveIndicatorRegistration,
  resolveCalcParams,
} from "@/lib/chart-indicators";
import { scriptEngine } from "@/lib/scripting/engine";
import { useToast } from "@/lib/toast";

const PRIMARY_CHART_ID = "mersadx-chart";

type KLineChartAdapterProps = {
  symbol: string;
  interval: string;
  chartType: ChartType;
  height?: number | string;
  width?: number | string;
  paneId?: string;
  isPrimary?: boolean;
  onChartReady?: (chart: any) => void;
};

type CandleType =
  | "candle_solid"
  | "candle_stroke"
  | "candle_up_stroke"
  | "candle_down_stroke"
  | "ohlc"
  | "area";

const CANDLE_TYPE_MAP: Record<ChartType, CandleType> = {
  candles: "candle_solid",
  "hollow-candles": "candle_stroke",
  "hollow-up": "candle_up_stroke",
  "hollow-down": "candle_down_stroke",
  ohlc: "ohlc",
  area: "area",
  line: "area",
  "heikin-ashi": "candle_solid",
  baseline: "area",
  "step-line": "area",
};

const TOOL_TO_OVERLAY: Partial<Record<DrawingTool, string>> = {
  trendline: "segment",
  "horizontal-line": "horizontalStraightLine",
  "vertical-line": "verticalStraightLine",
  "horizontal-ray": "horizontalRayLine",
  "vertical-ray": "verticalRayLine",
  "parallel-channel": "parallelStraightLine",
  rectangle: "rectZone",
  "fib-retracement": "fibonacciLine",
  "elliott-wave": "elliottWave",
  brush: "brush",
  text: "simpleAnnotation",
  "price-range": "priceRange",
  "long-short": "longShortPosition",
};

let kcLocaleRegistered = false;

function toHeikinAshi(klines: Kline[]): Kline[] {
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

function toChartData(klines: Kline[]) {
  return klines.map((k) => ({
    timestamp: k.openTime,
    open: k.open,
    high: k.high,
    low: k.low,
    close: k.close,
    volume: k.volume,
    ...(k.takerBuyBaseVolume !== undefined ? { takerBuyBaseVolume: k.takerBuyBaseVolume } : {}),
  }));
}

function connectWithBackoff(
  url: string,
  onMessage: (data: any) => void,
  onStatus: (status: "connected" | "reconnecting") => void,
  maxDelayMs = 30000
) {
  let ws: WebSocket | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let active = true;
  let delay = 1000;

  const connect = () => {
    if (!active) return;
    ws = new WebSocket(url);

    ws.onopen = () => {
      delay = 1000;
      onStatus("connected");
    };

    ws.onmessage = (event: MessageEvent) => {
      try {
        onMessage(JSON.parse(event.data));
      } catch {
        // ignore malformed frames
      }
    };

    ws.onclose = () => {
      ws = null;
      onStatus("reconnecting");
      if (!active) return;
      reconnectTimer = setTimeout(() => {
        delay = Math.min(delay * 2, maxDelayMs);
        connect();
      }, delay);
    };

    ws.onerror = () => {
      // onclose triggers reconnect
    };
  };

  connect();

  return () => {
    active = false;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) {
      ws.onmessage = null;
      ws.onclose = null;
      ws.onerror = null;
      if (ws.readyState === WebSocket.CONNECTING) {
        const connectingWs = ws;
        connectingWs.onopen = () => connectingWs.close(1000, "cleanup");
      } else if (ws.readyState === WebSocket.OPEN) {
        ws.close(1000, "cleanup");
      }
    }
  };
}

function buildChartStyles(
  chartType: ChartType,
  theme: "dark" | "light",
  legendVisible: boolean,
  gridVisible: boolean,
  candleUpColor?: string | null,
  candleDownColor?: string | null,
  gridStyle: "solid" | "dashed" = "solid",
  gridOpacity = 1,
  crosshairVisible = true
) {
  const isDark = theme === "dark";
  const textColor = isDark ? "#8a8a90" : "#52525b";
  const strongText = isDark ? "#eaeaea" : "#111113";
  const lineColor = isDark ? "#232329" : "#e4e4e7";
  const gridLineColor = isDark
    ? `rgba(35, 35, 41, ${gridOpacity})`
    : `rgba(228, 228, 231, ${gridOpacity})`;
  const bgSurface = isDark ? "#131315" : "#ffffff";
  const bgSurface2 = isDark ? "#1c1c1f" : "#f4f4f5";
  const accentColor = isDark ? "#7c3aed" : "#6d28d9";
  const upColor = candleUpColor || (isDark ? "#22c55e" : "#15803d");
  const downColor = candleDownColor || (isDark ? "#ef4444" : "#b91c1c");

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
      bar: {
        upColor,
        downColor,
        noChangeColor: textColor,
        upBorderColor: upColor,
        downBorderColor: downColor,
        noChangeBorderColor: textColor,
        upWickColor: upColor,
        downWickColor: downColor,
        noChangeWickColor: textColor,
      },
      area:
        chartType === "baseline" || chartType === "step-line"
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
          : chartType === "line"
          ? {
              lineSize: 2,
              lineColor: accentColor,
              value: "close",
              smooth: false,
              backgroundColor: [
                { offset: 0, color: "rgba(124, 58, 237, 0)" },
                { offset: 1, color: "rgba(124, 58, 237, 0)" },
              ],
              point: { show: true, color: accentColor, rippleColor: "rgba(124, 58, 237, 0.25)" },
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
        showRule: legendVisible ? "always" : "none",
        title: { color: strongText },
        legend: { color: textColor },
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
          text: { color: "#ffffff" },
        },
      },
    },
    indicator: {
      lastValueMark: {
        text: { color: "#ffffff" },
      },
      tooltip: {
        showRule: legendVisible ? "always" : "none",
        title: { color: strongText },
        legend: { color: textColor },
      },
    },
    xAxis: {
      axisLine: { color: lineColor },
      tickLine: { color: lineColor },
      tickText: { color: textColor },
    },
    yAxis: {
      axisLine: { color: lineColor },
      tickLine: { color: lineColor },
      tickText: { color: textColor },
    },
    separator: {
      color: lineColor,
      activeBackgroundColor: "rgba(124, 58, 237, 0.2)",
    },
    crosshair: {
      show: crosshairVisible,
      horizontal: {
        line: { color: textColor },
        text: { backgroundColor: bgSurface2, color: strongText, borderColor: lineColor },
      },
      vertical: {
        line: { color: textColor },
        text: { backgroundColor: bgSurface2, color: strongText, borderColor: lineColor },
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

export const KLineChartAdapter: React.FC<KLineChartAdapterProps> = ({
  symbol,
  interval,
  chartType,
  height = "100%",
  width = "100%",
  paneId = PRIMARY_CHART_ID,
  isPrimary = true,
  onChartReady,
}) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<any>(null);
  const disposeRef = React.useRef<(() => void) | null>(null);
  const [chartReadyTick, setChartReadyTick] = React.useState(0);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const allKlinesRef = React.useRef<Kline[]>([]);
  const loadKlinesRef = React.useRef<((endTime?: number) => Promise<Kline[]>) | null>(null);
  const activeDrawIdRef = React.useRef<string | null>(null);
  const renderedIndMapRef = React.useRef<
    Map<string, { kcId: string; paneId: string; selectKey: string }>
  >(new Map());
  const renderedScriptMapRef = React.useRef<
    Map<string, { kcId: string; overlay: boolean; seriesSig: string }>
  >(new Map());
  const renderedCompareMapRef = React.useRef<Map<string, string>>(new Map());
  const wsSubscribeRef = React.useRef<{
    subscribeBar: (params: any) => void;
    unsubscribeBar: () => void;
  } | null>(null);
  const renderedEvalSigRef = React.useRef<Map<string, string>>(new Map());
  const notifiedScriptErrsRef = React.useRef<Map<string, string>>(new Map());
  const barsLoadSeqRef = React.useRef<number>(0);
  const replayVisibleCountRef = React.useRef<number>(50);
  const notifiedScriptAlertsRef = React.useRef<Set<string>>(new Set());

  const {
    symbol: storeSymbol,
    theme,
    legendVisible,
    gridVisible,
    gridStyle,
    gridOpacity,
    crosshairVisible,
    watermarkVisible,
    prevCloseVisible,
    priceScaleMode,
    setPriceScaleMode,
    priceInverted,
    priceAxisPosition,
    scalePriceOnly,
    bidAskVisible,
    volumeOverlay,
    candleUpColor,
    candleDownColor,
    stayInDrawingMode,
    activeIndicators,
    indicatorDefs,
    customScripts,
    updateCustomScriptResult,
    compareSymbols,
    aiZones,
    alerts,
    addAlert,
    setPrefillSymbol,
    setAlertsModalOpen,
    drawings,
    drawingsVisible,
    setDrawingsVisible,
    selectedTool,
    setSelectedTool,
    selectedDrawingId,
    setSelectedDrawingId,
    addDrawing,
    cloneDrawing,
    updateDrawing,
    magnetEnabled,
    replayMode,
    replayVisibleCount,
    setReplayVisibleCount,
    replayPickingBar,
    setReplayPickingBar,
    setConnectionStatus,
    chartActionsRef,
  } = useChartStore();
  const { locale, tx } = useLocale();
  const localeRef = React.useRef(locale);
  localeRef.current = locale;
  const { add: addToast } = useToast();
  const [contextMenu, setContextMenu] = React.useState<{
    x: number;
    y: number;
    price?: number;
  } | null>(null);
  const [drawCycle, setDrawCycle] = React.useState(0);
  const isMatchingPrimary = isPrimary || symbol === storeSymbol;
  const chartTypeRef = React.useRef<ChartType>(chartType);
  chartTypeRef.current = chartType;
  const replayModeRef = React.useRef(replayMode);
  replayModeRef.current = replayMode;
  replayVisibleCountRef.current = replayVisibleCount;
  const stayInDrawingModeRef = React.useRef(stayInDrawingMode);
  stayInDrawingModeRef.current = stayInDrawingMode;
  const delayed = isDelayedSymbol(symbol);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let chart: any = null;
    let disposed = false;
    let resizeObs: ResizeObserver | null = null;
    const indMap = renderedIndMapRef.current;
    const scriptMap = renderedScriptMapRef.current;
    const cmpMap = renderedCompareMapRef.current;
    const evalSigMap = renderedEvalSigRef.current;
    setLoadError(null);

    (async () => {
      await ensureCustomChartRegistrations();
      const { init, dispose, registerLocale } = await import("klinecharts");
      if (disposed) return;

      if (!kcLocaleRegistered) {
        kcLocaleRegistered = true;
        registerLocale("ar", {
          time: "الوقت:",
          open: "فتح:",
          high: "أعلى:",
          low: "أدنى:",
          close: "إغلاق:",
          volume: "الحجم:",
          change: "التغير:",
          turnover: "السيولة:",
          second: "ث",
          minute: "د",
          hour: "س",
          day: "ي",
          week: "أ",
          month: "ش",
          year: "ع",
        });
      }

      disposeRef.current = () => {
        try {
          dispose(el);
        } catch {
          // ignore
        }
      };

      chart = init(el, {
        locale: locale === "ar" ? "ar" : "en-US",
        layout: {
          yAxis: {
            position: priceAxisPosition,
          },
        },
        styles: buildChartStyles(
          chartType,
          theme,
          legendVisible,
          gridVisible,
          candleUpColor,
          candleDownColor,
          gridStyle,
          gridOpacity,
          crosshairVisible
        ) as any,
      });
      if (!chart) return;

      (el as any).__chartInstance = chart;
      chartRef.current = chart;
      indMap.clear();
      scriptMap.clear();
      cmpMap.clear();

      if (isPrimary) {
        chartActionsRef.current = {
          zoomIn: () => chart.zoomAtCoordinate(1.2),
          zoomOut: () => chart.zoomAtCoordinate(0.8),
          scrollLeft: () => chart.scrollByDistance(120),
          scrollRight: () => chart.scrollByDistance(-120),
          resetView: () => chart.scrollToRealTime(200),
          clearOverlays: () => chart.removeOverlay({ groupId: "user-drawings" }),
          scrollToTimestamp: (timestampMs: number) => {
            chart.scrollToTimestamp(timestampMs, 200);
          },
          zoomToRangeDays: (days: number) => {
            const raw = allKlinesRef.current;
            if (!raw.length) return;
            const lastTs = raw[raw.length - 1].openTime;
            let targetBars = raw.length;
            if (days > 0) {
              const cutoff = lastTs - days * 86_400_000;
              const count = raw.filter((k) => k.openTime >= cutoff).length;
              targetBars = Math.max(12, count);
            }
            const mainWidth = chart.getSize?.("candle_pane", "main")?.width ?? 760;
            const space = Math.min(42, Math.max(2.5, mainWidth / Math.max(12, targetBars)));
            chart.setBarSpace?.(space);
            chart.scrollToRealTime(150);
          },
          getReplayState: () => {
            const raw = allKlinesRef.current;
            const totalBars = raw.length;
            const idx = replayModeRef.current
              ? Math.min(totalBars - 1, Math.max(0, replayVisibleCountRef.current - 1))
              : totalBars - 1;
            const currentPrice = idx >= 0 ? raw[idx]?.close : undefined;
            return { totalBars, currentPrice };
          },
          getSnapshot: () => {
            const bars = allKlinesRef.current.slice(-200).map((k) => ({
              time: k.openTime,
              open: k.open,
              high: k.high,
              low: k.low,
              close: k.close,
              volume: k.volume,
            }));
            const kcInds = chart?.getIndicators?.() ?? [];
            const indicators = kcInds.map((ind: any) => {
              const res = ind.result ?? [];
              const latestRow = res[res.length - 1] ?? {};
              const numeric: Record<string, number | undefined> = {};
              for (const [k, v] of Object.entries(latestRow)) {
                if (!k.startsWith("_") && typeof v === "number" && Number.isFinite(v)) {
                  numeric[k] = v;
                }
              }
              return {
                id: ind.id ?? ind.name,
                name: ind.shortName || ind.name,
                latest: numeric,
              };
            });
            return { symbol, timeframe: interval, bars, indicators };
          },
          exportImage: () => {
            try {
              const url = chart.getConvertPictureUrl(
                true,
                "png",
                theme === "dark" ? "#131315" : "#ffffff"
              );
              if (!url) return;
              const link = document.createElement("a");
              link.download = `mersadx-${symbol}-${interval}-${Date.now()}.png`;
              link.href = url;
              document.body.appendChild(link);
              link.click();
              document.body.removeChild(link);
            } catch {
              // ignore
            }
          },
        };
      }

      const periodMap: Record<
        string,
        { type: "minute" | "hour" | "day" | "week" | "month"; span: number }
      > = {
        "1m": { type: "minute", span: 1 },
        "3m": { type: "minute", span: 3 },
        "5m": { type: "minute", span: 5 },
        "15m": { type: "minute", span: 15 },
        "30m": { type: "minute", span: 30 },
        "1h": { type: "hour", span: 1 },
        "2h": { type: "hour", span: 2 },
        "4h": { type: "hour", span: 4 },
        "6h": { type: "hour", span: 6 },
        "8h": { type: "hour", span: 8 },
        "12h": { type: "hour", span: 12 },
        "1d": { type: "day", span: 1 },
        "3d": { type: "day", span: 3 },
        "1w": { type: "week", span: 1 },
        "1M": { type: "month", span: 1 },
      };
      const period = periodMap[interval] ?? { type: "hour", span: 1 };

      const assetClass = detectAssetClass(symbol);

      const loadKlines = async (endTime?: number): Promise<Kline[]> => {
        if (delayed) {
          const candles = await fetchMarketOhlcv(
            symbol,
            interval,
            assetClass as NonCryptoAssetClass,
            endTime
          );
          return candles.map(marketCandleToKline);
        }
        return endTime
          ? fetchKlines(symbol, interval, 500, endTime)
          : fetchKlines(symbol, interval, 500);
      };
      loadKlinesRef.current = loadKlines;

      const precision = delayed || symbol.endsWith("=X") ? 4 : 2;
      chart.setSymbol({ ticker: symbol, pricePrecision: precision, volumePrecision: 4 } as any);
      chart.setPeriod(period);
      chart.overrideYAxis({ paneId: "candle_pane", name: priceScaleMode });

      setConnectionStatus(delayed ? "delayed" : "live");

      const dataHandlers = {
        getBars: async (params: any) => {
          const { type, timestamp, callback } = params;
          try {
            if (type === "init") {
              const klines = await loadKlines();
              if (disposed) return;
              setLoadError(null);
              allKlinesRef.current = klines;
              barsLoadSeqRef.current += 1;
              const slice = replayModeRef.current
                ? klines.slice(0, Math.min(klines.length, Math.max(10, replayVisibleCount)))
                : klines;
              const formatted = toChartData(
                chartTypeRef.current === "heikin-ashi" ? toHeikinAshi(slice) : slice
              );
              callback(formatted, {
                forward: !delayed && !replayModeRef.current && klines.length >= 500,
                backward: false,
              });
              setChartReadyTick((n) => n + 1);
            } else if (type === "forward") {
              if (delayed || replayModeRef.current) {
                callback([], { forward: false });
                return;
              }
              const endTime = timestamp ? timestamp - 1 : undefined;
              const klines = await loadKlines(endTime);
              if (disposed) return;
              if (klines.length > 0) {
                allKlinesRef.current = [...klines, ...allKlinesRef.current];
              }
              const formatted = toChartData(
                chartTypeRef.current === "heikin-ashi" ? toHeikinAshi(klines) : klines
              );
              callback(formatted, { forward: klines.length >= 500 });
            } else {
              callback([], { backward: false });
            }
          } catch (err: any) {
            if (!disposed && type === "init") {
              setLoadError(
                delayed
                  ? tx(
                      "تعذر تحميل بيانات الأصل من خادم الأسواق (mersadx-api).",
                      "Failed to load delayed market data from API server."
                    )
                  : err?.message || tx("فشل تحميل الشموع", "Failed to load candles")
              );
            }
            callback([], { forward: false, backward: false });
          }
        },
        subscribeBar: (params: any) => {
          if (disposed || delayed || replayModeRef.current) return;
          const prevCleanup = (chart as any).__wsCleanup;
          if (prevCleanup) prevCleanup();
          const { callback } = params;
          const wsUrl = klineWsUrl(symbol, interval);

          const cleanup = connectWithBackoff(
            wsUrl,
            (msg: any) => {
              const k = msg?.k;
              if (!k) return;
              const rawBar: Kline = {
                openTime: Number(k.t),
                open: Number(k.o),
                high: Number(k.h),
                low: Number(k.l),
                close: Number(k.c),
                volume: Number(k.v),
                closeTime: Number(k.T ?? k.t),
                quoteVolume: Number(k.q ?? 0),
                trades: Number(k.n ?? 0),
                takerBuyBaseVolume: Number(k.V ?? 0),
                takerBuyQuoteVolume: Number(k.Q ?? 0),
              };
              const existing = allKlinesRef.current;
              const last = existing[existing.length - 1];
              if (last && last.openTime === rawBar.openTime) {
                existing[existing.length - 1] = rawBar;
              } else {
                existing.push(rawBar);
              }
              if (chartTypeRef.current === "heikin-ashi") {
                const haList = toHeikinAshi(existing.slice(-2));
                const haTick = haList[haList.length - 1];
                if (haTick) {
                  callback({
                    timestamp: haTick.openTime,
                    open: haTick.open,
                    high: haTick.high,
                    low: haTick.low,
                    close: haTick.close,
                    volume: haTick.volume,
                    takerBuyBaseVolume: rawBar.takerBuyBaseVolume,
                  });
                }
                return;
              }
              callback({
                timestamp: rawBar.openTime,
                open: rawBar.open,
                high: rawBar.high,
                low: rawBar.low,
                close: rawBar.close,
                volume: rawBar.volume,
                takerBuyBaseVolume: rawBar.takerBuyBaseVolume,
              });
            },
            (status) => {
              if (disposed || replayModeRef.current) return;
              setConnectionStatus(
                delayed ? "delayed" : status === "connected" ? "live" : "reconnecting"
              );
            }
          );

          (chart as any).__wsCleanup = cleanup;
        },
        unsubscribeBar: () => {
          const cleanup = (chart as any).__wsCleanup;
          if (cleanup) {
            cleanup();
            (chart as any).__wsCleanup = null;
          }
        },
      };

      wsSubscribeRef.current = {
        subscribeBar: dataHandlers.subscribeBar,
        unsubscribeBar: dataHandlers.unsubscribeBar,
      };
      chart.setDataLoader(dataHandlers);

      if (typeof ResizeObserver !== "undefined") {
        resizeObs = new ResizeObserver(() => {
          chartRef.current?.resize();
        });
        resizeObs.observe(el);
      }

      chart.resize();
      onChartReady?.(chart);
      setChartReadyTick((n) => n + 1);
    })();

    return () => {
      disposed = true;
      resizeObs?.disconnect();
      if (isPrimary) chartActionsRef.current = null;
      if (chart) {
        try {
          (chart as any)?.__wsCleanup?.();
          (chart as any).__wsCleanup = null;
        } catch {
          // ignore
        }
        try {
          disposeRef.current?.();
        } catch {
          // ignore
        }
      }
      loadKlinesRef.current = null;
      allKlinesRef.current = [];
      evalSigMap.clear();
      chartRef.current = null;
      indMap.clear();
      scriptMap.clear();
      cmpMap.clear();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, interval, replayMode, isPrimary]);

  // Update chart locale dynamically when AR/EN switches
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setLocale(locale === "ar" ? "ar" : "en-US");
  }, [locale, chartReadyTick]);

  // Update price scale mode, inversion, axis side, and price-only scaling
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setLayoutOptions?.({ yAxis: { position: priceAxisPosition } });
    chart.overrideYAxis({
      paneId: "candle_pane",
      name: priceScaleMode,
      reverse: priceInverted,
      position: priceAxisPosition,
      createRange: ({ chart: kc, defaultRange }: any) => {
        if (!scalePriceOnly) return defaultRange;
        const vr = kc.getVisibleRange?.();
        const bars = kc.getDataList?.() ?? [];
        if (!vr || bars.length === 0) return defaultRange;
        const from = Math.max(0, Math.floor(vr.from));
        const to = Math.min(bars.length - 1, Math.ceil(vr.to));
        let minP = Infinity;
        let maxP = -Infinity;
        for (let i = from; i <= to; i++) {
          const b = bars[i];
          if (!b) continue;
          if (b.low < minP) minP = b.low;
          if (b.high > maxP) maxP = b.high;
        }
        if (!Number.isFinite(minP) || !Number.isFinite(maxP) || maxP <= minP) {
          return defaultRange;
        }
        const span = maxP - minP;
        const lo = minP - span * 0.06;
        const hi = maxP + span * 0.06;
        return {
          ...defaultRange,
          from: lo,
          to: hi,
          range: hi - lo,
          realFrom: lo,
          realTo: hi,
          realRange: hi - lo,
          displayFrom: lo,
          displayTo: hi,
          displayRange: hi - lo,
        };
      },
    });
  }, [priceScaleMode, priceInverted, priceAxisPosition, scalePriceOnly, chartReadyTick]);

  // Transform bars live when switching chartType (e.g. Heikin-Ashi) or Replay steps
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart || allKlinesRef.current.length === 0) return;
    const raw = allKlinesRef.current;
    const slice = replayMode
      ? raw.slice(0, Math.min(raw.length, Math.max(10, replayVisibleCount)))
      : raw;
    const formatted = toChartData(
      chartType === "heikin-ashi" ? toHeikinAshi(slice) : slice
    );
    chart.setDataLoader({
      getBars: async ({ type, timestamp, callback }: any) => {
        if (type === "init") {
          callback(formatted, {
            forward: !delayed && !replayMode && raw.length >= 500,
            backward: false,
          });
        } else if (type === "forward" && !delayed && !replayMode && loadKlinesRef.current) {
          try {
            const older = await loadKlinesRef.current(timestamp ? timestamp - 1 : undefined);
            if (older.length > 0) {
              allKlinesRef.current = [...older, ...allKlinesRef.current];
            }
            const olderFmt = toChartData(
              chartType === "heikin-ashi" ? toHeikinAshi(older) : older
            );
            callback(olderFmt, { forward: older.length >= 500 });
          } catch {
            callback([], { forward: false });
          }
        } else {
          callback([], { forward: false, backward: false });
        }
      },
      subscribeBar: wsSubscribeRef.current?.subscribeBar,
      unsubscribeBar: wsSubscribeRef.current?.unsubscribeBar,
    });
  }, [chartType, replayMode, replayVisibleCount, delayed]);

  // Update chart styles when chartType, theme, legendVisible, grid, crosshair, or candle colors change
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.setStyles(
      buildChartStyles(
        chartType,
        theme,
        legendVisible,
        gridVisible,
        candleUpColor,
        candleDownColor,
        gridStyle,
        gridOpacity,
        crosshairVisible
      ) as any
    );
    chart.removeIndicator({ id: "chart_custom_series" });
    if (chartType === "baseline") {
      chart.createIndicator(
        { id: "chart_custom_series", name: "MX_CHART_BASELINE", paneId: "candle_pane" },
        true
      );
    } else if (chartType === "step-line") {
      chart.createIndicator(
        { id: "chart_custom_series", name: "MX_CHART_STEPLINE", paneId: "candle_pane" },
        true
      );
    }
  }, [
    chartType,
    theme,
    legendVisible,
    gridVisible,
    candleUpColor,
    candleDownColor,
    gridStyle,
    gridOpacity,
    crosshairVisible,
    chartReadyTick,
  ]);

  // Sync active indicators onto the chart (recreate cleanly when panel or select params change)
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const visibleActive = activeIndicators.filter((i) => i.visible);
    const wantedIds = new Set(visibleActive.map((i) => i.id));

    for (const [storeId, meta] of renderedIndMapRef.current.entries()) {
      if (!wantedIds.has(storeId)) {
        chart.removeIndicator({ id: meta.kcId });
        renderedIndMapRef.current.delete(storeId);
      }
    }

    for (const inst of visibleActive) {
      const def = indicatorDefs.find((d) => d.id === inst.defId);
      const reg = resolveIndicatorRegistration(inst.defId);
      const targetPaneId =
        inst.panel === "price" || (inst.defId === "vol" && volumeOverlay)
          ? "candle_pane"
          : `pane_${inst.id}`;
      const rawNumericParams = (def?.params ?? [])
        .filter((p) => p.type === "number")
        .map((p) => Number(inst.params[p.key] ?? p.default));
      const calcParams = resolveCalcParams(inst.defId, rawNumericParams, inst.params);

      const selectEntries = (def?.params ?? [])
        .filter((p) => p.type === "select" || p.type === "boolean")
        .map((p) => [p.key, inst.params[p.key] ?? p.default] as const);
      const extendData = selectEntries.length > 0 ? Object.fromEntries(selectEntries) : undefined;
      const selectKey = JSON.stringify(extendData ?? {});

      const styles = inst.color
        ? {
            lines: [{ color: inst.color }],
            bars: [{ upColor: inst.color, downColor: inst.color, noChangeColor: inst.color }],
            circles: [
              {
                color: inst.color,
                upColor: inst.color,
                downColor: inst.color,
                noChangeColor: inst.color,
              },
            ],
          }
        : undefined;

      const existing = renderedIndMapRef.current.get(inst.id);
      if (existing && (existing.paneId !== targetPaneId || existing.selectKey !== selectKey)) {
        chart.removeIndicator({ id: existing.kcId });
        renderedIndMapRef.current.delete(inst.id);
      }

      const current = renderedIndMapRef.current.get(inst.id);
      if (current) {
        chart.overrideIndicator({
          id: current.kcId,
          name: reg.kcName,
          calcParams,
          ...(extendData ? { extendData } : {}),
          ...(styles ? { styles } : {}),
        });
      } else {
        const createdId = chart.createIndicator(
          {
            id: `ind_${inst.id}`,
            name: reg.kcName,
            paneId: targetPaneId,
            calcParams,
            ...(extendData ? { extendData } : {}),
            ...(styles ? { styles } : {}),
          },
          true
        );
        if (createdId) {
          renderedIndMapRef.current.set(inst.id, {
            kcId: createdId,
            paneId: targetPaneId,
            selectKey,
          });
        }
      }
    }
  }, [activeIndicators, indicatorDefs, volumeOverlay, chartReadyTick]);

  // Auto main-pane Volume overlay when enabled without explicit VOL indicator
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const hasExplicitVol = activeIndicators.some((i) => i.defId === "vol" && i.visible);
    chart.removeIndicator({ id: "auto_vol_overlay" });
    if (volumeOverlay && !hasExplicitVol) {
      chart.createIndicator(
        {
          id: "auto_vol_overlay",
          name: "VOL",
          paneId: "candle_pane",
          styles: {
            bars: [
              {
                upColor: "rgba(34, 197, 94, 0.28)",
                downColor: "rgba(239, 68, 68, 0.28)",
                noChangeColor: "rgba(138, 138, 144, 0.28)",
              },
            ],
          },
        },
        true
      );
    }
  }, [volumeOverlay, activeIndicators, chartReadyTick]);

  // Live best Bid/Ask price lines for crypto symbols (Binance bookTicker)
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "bid-ask" });
    if (!bidAskVisible || delayed || !isPrimary) return;

    let active = true;
    const fetchBook = async () => {
      try {
        const res = await fetch(
          `https://data-api.binance.vision/api/v3/ticker/bookTicker?symbol=${encodeURIComponent(
            symbol.toUpperCase()
          )}`
        );
        if (!res.ok || !active) return;
        const data = await res.json();
        const bid = Number(data?.bidPrice);
        const ask = Number(data?.askPrice);
        const ts = allKlinesRef.current[0]?.openTime ?? Date.now();
        if (!active || !chartRef.current) return;
        chartRef.current.removeOverlay({ groupId: "bid-ask" });
        if (Number.isFinite(bid) && bid > 0) {
          chartRef.current.createOverlay({
            name: "priceLine",
            groupId: "bid-ask",
            lock: true,
            points: [{ timestamp: ts, value: bid }],
            extendData: "Bid",
            styles: {
              line: { color: "rgba(34, 197, 94, 0.65)", style: "dashed", dashedValue: [3, 3], size: 1 },
              text: { color: "#ffffff", backgroundColor: "#15803d" },
            },
          });
        }
        if (Number.isFinite(ask) && ask > 0) {
          chartRef.current.createOverlay({
            name: "priceLine",
            groupId: "bid-ask",
            lock: true,
            points: [{ timestamp: ts, value: ask }],
            extendData: "Ask",
            styles: {
              line: { color: "rgba(239, 68, 68, 0.65)", style: "dashed", dashedValue: [3, 3], size: 1 },
              text: { color: "#ffffff", backgroundColor: "#b91c1c" },
            },
          });
        }
      } catch {
        // ignore offline bookTicker failure
      }
    };
    void fetchBook();
    const id = setInterval(() => void fetchBook(), 5000);
    return () => {
      active = false;
      clearInterval(id);
      chartRef.current?.removeOverlay({ groupId: "bid-ask" });
    };
  }, [bidAskVisible, delayed, isPrimary, symbol, chartReadyTick]);

  // Re-evaluate custom scripts automatically when candles reload OR script inputs change
  React.useEffect(() => {
    if (!isPrimary || allKlinesRef.current.length === 0 || customScripts.length === 0) return;

    const candleSlice = allKlinesRef.current.slice(-500).map((k) => ({
      time: k.openTime,
      open: k.open,
      high: k.high,
      low: k.low,
      close: k.close,
      volume: k.volume,
    }));
    const timestamps = candleSlice.map((c) => c.time);
    let cancelled = false;

    for (const scr of customScripts) {
      if (!scr.source || !scr.language) continue;
      const evalSig = `${symbol}:${interval}:${barsLoadSeqRef.current}:${scr.language}:${scr.source.length}:${JSON.stringify(scr.inputs ?? {})}`;
      if (renderedEvalSigRef.current.get(scr.id) === evalSig) continue;
      renderedEvalSigRef.current.set(scr.id, evalSig);

      void scriptEngine
        .run(scr.language, scr.source, {
          candles: candleSlice,
          inputs: scr.inputs ?? {},
        })
        .then((res) => {
          if (cancelled) return;
          if (res.ok && res.result) {
            notifiedScriptErrsRef.current.delete(scr.id);
            updateCustomScriptResult(scr.id, res.result, timestamps);
          } else if (res.error) {
            const prevErr = notifiedScriptErrsRef.current.get(scr.id);
            if (prevErr !== res.error) {
              notifiedScriptErrsRef.current.set(scr.id, res.error);
              addToast({
                title: scr.title || tx("خطأ في السكربت", "Script Error"),
                description: res.error,
                type: "error",
                duration: 4000,
              });
            }
          }
        })
        .catch((err: any) => {
          if (cancelled) return;
          const msg = err?.message || tx("تعذر تشغيل السكربت", "Script evaluation failed");
          const prevErr = notifiedScriptErrsRef.current.get(scr.id);
          if (prevErr !== msg) {
            notifiedScriptErrsRef.current.set(scr.id, msg);
            addToast({
              title: scr.title || tx("خطأ في السكربت", "Script Error"),
              description: msg,
              type: "error",
              duration: 4000,
            });
          }
        });
    }

    return () => {
      cancelled = true;
    };
  }, [isPrimary, symbol, interval, chartReadyTick, customScripts, updateCustomScriptResult, addToast, tx]);

  // Sync Custom Scripts onto the chart (only on matching primary symbol pane)
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const visibleScripts = isMatchingPrimary ? customScripts.filter((s) => s.visible) : [];
    const wanted = new Set(visibleScripts.map((s) => s.id));

    for (const [sId, meta] of renderedScriptMapRef.current.entries()) {
      if (!wanted.has(sId)) {
        chart.removeIndicator({ id: meta.kcId });
        renderedScriptMapRef.current.delete(sId);
      }
    }

    chart.removeOverlay({ groupId: "script-markers" });

    for (const s of visibleScripts) {
      const seriesSig = JSON.stringify(s.result.series.map((x) => [x.name, x.values.length, x.values[x.values.length - 1]]));
      const existing = renderedScriptMapRef.current.get(s.id);
      if (existing && (existing.overlay !== s.overlay || existing.seriesSig !== seriesSig)) {
        chart.removeIndicator({ id: existing.kcId });
        renderedScriptMapRef.current.delete(s.id);
      }

      if (!renderedScriptMapRef.current.has(s.id)) {
        const createdId = chart.createIndicator(
          {
            id: `scr_${s.id}`,
            name: "MX_CUSTOM_SCRIPT",
            shortName: s.title || "SCRIPT",
            paneId: s.overlay ? "candle_pane" : `pane_scr_${s.id}`,
            extendData: { series: s.result.series, timestamps: s.timestamps },
          },
          true
        );
        if (createdId) {
          renderedScriptMapRef.current.set(s.id, {
            kcId: createdId,
            overlay: s.overlay,
            seriesSig,
          });
        }
      }

      for (const m of s.result.markers ?? []) {
        chart.createOverlay({
          name: "mxScriptMarker",
          groupId: "script-markers",
          lock: true,
          points: [{ timestamp: m.time, value: m.price }],
          extendData: { symbol: m.symbol, color: m.color, position: m.position },
        });
      }

      if (isPrimary) {
        for (const a of (s.result.alerts ?? []).slice(0, 2)) {
          const alertKey = `${s.id}:${symbol}:${a.message}`;
          if (!notifiedScriptAlertsRef.current.has(alertKey)) {
            notifiedScriptAlertsRef.current.add(alertKey);
            addToast({
              title: s.title || tx("تنبيه سكربت", "Script Alert"),
              description: a.message,
              type: "info",
              duration: 4000,
            });
          }
        }
      }
    }
  }, [customScripts, isMatchingPrimary, isPrimary, symbol, chartReadyTick, addToast, tx]);

  // Sync Compare Symbols onto the chart
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;

    const wanted = isMatchingPrimary ? new Set(compareSymbols) : new Set<string>();
    for (const [sym, kcId] of renderedCompareMapRef.current.entries()) {
      if (!wanted.has(sym)) {
        chart.removeIndicator({ id: kcId });
        renderedCompareMapRef.current.delete(sym);
      }
    }

    let cancelled = false;
    const palette = ["#f59e0b", "#06b6d4", "#ec4899"];
    compareSymbols.forEach((cmpSym, idx) => {
      if (renderedCompareMapRef.current.has(cmpSym)) return;
      (async () => {
        try {
          const cmpDelayed = isDelayedSymbol(cmpSym);
          const klines = cmpDelayed
            ? (
                await fetchMarketOhlcv(
                  cmpSym,
                  interval,
                  detectAssetClass(cmpSym) as NonCryptoAssetClass
                )
              ).map(marketCandleToKline)
            : await fetchKlines(cmpSym, interval, 500);
          if (cancelled || !chartRef.current || renderedCompareMapRef.current.has(cmpSym)) return;
          const pointsByTime: Record<number, number> = {};
          const seriesPoints: Array<{ ts: number; close: number }> = [];
          for (const k of klines) {
            const ts = toEpochMs(k.openTime);
            pointsByTime[ts] = k.close;
            seriesPoints.push({ ts, close: k.close });
          }
          seriesPoints.sort((a, b) => a.ts - b.ts);
          const createdId = chartRef.current.createIndicator(
            {
              id: `cmp_${cmpSym}`,
              name: "MX_COMPARE",
              shortName: `${cmpSym} %`,
              paneId: "pane_compare",
              extendData: {
                symbol: cmpSym,
                color: palette[idx % palette.length],
                pointsByTime,
                seriesPoints,
              },
              styles: { lines: [{ color: palette[idx % palette.length] }] },
            },
            true
          );
          if (createdId) {
            renderedCompareMapRef.current.set(cmpSym, createdId);
          }
        } catch {
          // ignore compare failure
        }
      })();
    });

    return () => {
      cancelled = true;
    };
  }, [compareSymbols, interval, isMatchingPrimary, chartReadyTick]);

  // Sync Active Price Alert Lines onto KLineChart
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "alert-lines" });
    const symAlerts = alerts.filter(
      (a) =>
        a.active &&
        a.symbol === symbol &&
        (a.condition === "priceAbove" || a.condition === "priceBelow" || a.condition === "cross")
    );
    const lastBar = allKlinesRef.current[allKlinesRef.current.length - 1];
    if (!lastBar || symAlerts.length === 0) return;

    for (const a of symAlerts) {
      const color =
        a.condition === "priceAbove"
          ? "#22c55e"
          : a.condition === "priceBelow"
          ? "#ef4444"
          : "#7c3aed";
      chart.createOverlay({
        name: "priceLine",
        groupId: "alert-lines",
        lock: true,
        points: [{ timestamp: lastBar.openTime, value: a.value }],
        styles: {
          line: { color, style: "dashed", dashedValue: [6, 4], size: 1 },
          text: { color: "#ffffff", backgroundColor: color },
        },
      });
    }
  }, [alerts, symbol, chartReadyTick]);

  // Previous UTC day close reference line
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "prev-close" });
    if (!prevCloseVisible || !isPrimary) return;
    const raw = allKlinesRef.current;
    if (raw.length < 2) return;
    const latestDay = new Date(raw[raw.length - 1].openTime).toISOString().slice(0, 10);
    let prevBar = null as Kline | null;
    for (let i = raw.length - 2; i >= 0; i--) {
      if (new Date(raw[i].openTime).toISOString().slice(0, 10) !== latestDay) {
        prevBar = raw[i];
        break;
      }
    }
    if (!prevBar) return;
    const isDark = theme === "dark";
    chart.createOverlay({
      name: "priceLine",
      groupId: "prev-close",
      lock: true,
      points: [{ timestamp: raw[0].openTime, value: prevBar.close }],
      styles: {
        line: {
          color: isDark ? "rgba(148, 163, 184, 0.45)" : "rgba(100, 116, 139, 0.45)",
          style: "dashed",
          dashedValue: [4, 4],
          size: 1,
        },
        text: {
          color: isDark ? "#cbd5e1" : "#334155",
          backgroundColor: isDark ? "rgba(30, 41, 59, 0.85)" : "rgba(241, 245, 249, 0.92)",
        },
      },
    });
  }, [prevCloseVisible, theme, symbol, interval, isPrimary, chartReadyTick]);

  // Sync AI Analysis Zones (editable & scoped to matching symbol pane)
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "ai-zones" });
    if (!isMatchingPrimary || aiZones.length === 0) return;

    aiZones.forEach((z) => {
      chart.createOverlay({
        name: "aiZone",
        groupId: "ai-zones",
        lock: false,
        points: [
          { timestamp: z.time_start, value: z.price_high },
          { timestamp: z.time_end, value: z.price_low },
        ],
        extendData: z,
      });
    });
  }, [aiZones, isMatchingPrimary, chartReadyTick]);

  // Sync persisted Drawings (scoped to matching symbol pane with drag-sync & properties)
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    chart.removeOverlay({ groupId: "user-drawings" });
    if (!drawingsVisible || !isMatchingPrimary) return;

    for (const d of drawings) {
      if (!d.visible) continue;
      if (d.visibilityTf === "current" && d.timeframe && d.timeframe !== interval) continue;
      const overlayName = TOOL_TO_OVERLAY[d.tool];
      if (!overlayName || !Array.isArray(d.points) || d.points.length === 0) continue;
      if (typeof d.points[0] === "number") continue;
      chart.createOverlay({
        id: d.id,
        name: overlayName,
        groupId: "user-drawings",
        lock: Boolean(d.locked),
        points: d.points as Array<{ timestamp: number; value: number }>,
        extendData: d.label,
        styles: {
          line: {
            color: d.color || "#7c3aed",
            size: d.lineWidth || 1.5,
            style: d.lineStyle === "dashed" ? "dashed" : "solid",
            dashedValue: [6, 4],
          },
        },
        onClick: () => {
          setSelectedDrawingId(d.id);
        },
        onPressedMoveEnd: (event: any) => {
          const pts = (event?.overlay?.points ?? []).map((p: any) => ({
            timestamp: Number(p.timestamp),
            value: Number(p.value),
            dataIndex: p.dataIndex,
          }));
          if (pts.length > 0) {
            updateDrawing(d.id, { points: pts });
          }
        },
      });
      if (
        d.label &&
        d.label.trim() &&
        !["text", "rectangle", "elliott-wave", "price-range", "long-short"].includes(d.tool)
      ) {
        chart.createOverlay({
          id: `${d.id}-lbl`,
          name: "mxTextBadge",
          groupId: "user-drawings",
          lock: true,
          points: [d.points[0] as { timestamp: number; value: number }],
          extendData: d.label.trim(),
          styles: { line: { color: d.color || "#7c3aed" } },
        });
      }
    }
  }, [drawings, drawingsVisible, interval, isMatchingPrimary, chartReadyTick, setSelectedDrawingId, updateDrawing]);

  // Interactive drawing
  React.useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !isPrimary) return;

    if (activeDrawIdRef.current) {
      chart.removeOverlay({ id: activeDrawIdRef.current });
      activeDrawIdRef.current = null;
    }

    if (!selectedTool || selectedTool === "crosshair" || selectedTool === "magnet") {
      return;
    }

    const overlayName = TOOL_TO_OVERLAY[selectedTool];
    if (!overlayName) return;

    const draftId = `draft-${Date.now()}`;
    const created = chart.createOverlay({
      name: overlayName,
      id: draftId,
      groupId: "draft-drawing",
      mode: magnetEnabled ? "weak_magnet" : "normal",
      onDrawEnd: (event: any) => {
        activeDrawIdRef.current = null;
        const pts = (event?.overlay?.points ?? []).map((p: any) => ({
          timestamp: Number(p.timestamp),
          value: Number(p.value),
          dataIndex: p.dataIndex,
        }));
        chart.removeOverlay({ id: draftId });
        if (pts.length > 0) {
          const newId =
            typeof crypto !== "undefined" && crypto.randomUUID
              ? crypto.randomUUID()
              : `draw-${Date.now()}`;
          addDrawing({
            id: newId,
            tool: selectedTool,
            points: pts,
            color: "#7c3aed",
            visible: true,
            timeframe: interval,
            ...(selectedTool === "text"
              ? { label: localeRef.current === "ar" ? "ملاحظة" : "Note" }
              : {}),
          });
          setSelectedDrawingId(newId);
        }
        if (stayInDrawingModeRef.current) {
          setDrawCycle((c) => c + 1);
        } else {
          setSelectedTool(null);
        }
      },
    });
    if (typeof created === "string") {
      activeDrawIdRef.current = created;
    }
  }, [selectedTool, magnetEnabled, isPrimary, drawCycle, interval, addDrawing, setSelectedTool, setSelectedDrawingId]);

  return (
    <div
      className={`relative w-full h-full min-h-[280px] bg-surface ${
        replayMode && replayPickingBar && isPrimary ? "cursor-crosshair" : ""
      }`}
      onClick={(e) => {
        if (contextMenu) setContextMenu(null);
        if (replayMode && replayPickingBar && isPrimary && chartRef.current) {
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = e.clientX - rect.left;
          const relY = e.clientY - rect.top;
          try {
            const converted = chartRef.current.convertFromPixel?.(
              [{ x: relX, y: relY }],
              { paneId: "candle_pane" }
            );
            const pt = Array.isArray(converted) ? converted[0] : converted;
            const total = allKlinesRef.current.length;
            if (typeof pt?.dataIndex === "number" && Number.isFinite(pt.dataIndex) && total > 0) {
              const targetIdx = Math.min(total - 1, Math.max(9, Math.round(pt.dataIndex)));
              setReplayVisibleCount(targetIdx + 1);
              setReplayPickingBar(false);
            }
          } catch {
            // ignore bar-pick conversion miss
          }
        }
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = e.clientX - rect.left;
        const relY = e.clientY - rect.top;
        let cursorPrice: number | undefined;
        try {
          const converted = chartRef.current?.convertFromPixel?.(
            [{ x: relX, y: relY }],
            { paneId: "candle_pane" }
          );
          const pt = Array.isArray(converted) ? converted[0] : converted;
          if (typeof pt?.value === "number" && Number.isFinite(pt.value)) {
            const dec = delayed || symbol.endsWith("=X") ? 4 : 2;
            cursorPrice = Number(pt.value.toFixed(dec));
          }
        } catch {
          // ignore coordinate conversion failure
        }
        setContextMenu({
          x: Math.min(rect.width - 205, Math.max(8, relX)),
          y: Math.min(rect.height - 230, Math.max(8, relY)),
          price: cursorPrice,
        });
      }}
    >
      {watermarkVisible && isPrimary && (
        <div
          className="pointer-events-none select-none absolute inset-0 flex items-center justify-center z-0 overflow-hidden"
          aria-hidden="true"
        >
          <span className="font-mono font-bold text-3xl sm:text-5xl tracking-wider text-text/[0.04]">
            {symbol} · {interval}
          </span>
        </div>
      )}
      <div
        ref={containerRef}
        id={paneId}
        className="w-full h-full relative z-[1]"
        style={{ width, height }}
        dir="ltr"
      />
      {contextMenu && (
        <div
          className="absolute z-30 w-52 rounded-lg border border-border bg-surface/95 backdrop-blur py-1 shadow-xl text-xs"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onClick={(e) => e.stopPropagation()}
        >
          {selectedDrawingId && drawings.some((d) => d.id === selectedDrawingId) && (
            <button
              className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-accent font-medium"
              onClick={() => {
                cloneDrawing(selectedDrawingId);
                setContextMenu(null);
              }}
            >
              {tx("نسخ الرسم المحدد", "Clone Drawing")}
            </button>
          )}
          {contextMenu.price !== undefined && (
            <>
              <button
                className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text font-mono"
                onClick={() => {
                  const lastClose = allKlinesRef.current[allKlinesRef.current.length - 1]?.close ?? contextMenu.price!;
                  addAlert({
                    symbol,
                    condition: contextMenu.price! >= lastClose ? "priceAbove" : "priceBelow",
                    value: contextMenu.price!,
                    timeframe: interval,
                    active: true,
                  });
                  addToast({
                    title: tx("تمت إضافة التنبيه", "Alert Added"),
                    description: `${symbol} @ ${contextMenu.price}`,
                    type: "success",
                    duration: 2500,
                  });
                  setContextMenu(null);
                }}
              >
                {tx(`تنبيه عند ${contextMenu.price}`, `Alert @ ${contextMenu.price}`)}
              </button>
              <button
                className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text font-mono"
                onClick={() => {
                  const lastTs =
                    allKlinesRef.current[allKlinesRef.current.length - 1]?.openTime ?? Date.now();
                  const id =
                    typeof crypto !== "undefined" && crypto.randomUUID
                      ? crypto.randomUUID()
                      : `draw-${Date.now()}`;
                  addDrawing({
                    id,
                    tool: "horizontal-line",
                    points: [{ timestamp: lastTs, value: contextMenu.price! }],
                    color: "#7c3aed",
                    visible: true,
                    timeframe: interval,
                  });
                  setContextMenu(null);
                }}
              >
                {tx(`خط أفقي @ ${contextMenu.price}`, `H-Line @ ${contextMenu.price}`)}
              </button>
            </>
          )}
          <button
            className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
            onClick={() => {
              setPrefillSymbol(symbol);
              setAlertsModalOpen(true);
              setContextMenu(null);
            }}
          >
            {tx(`نافذة التنبيهات (${symbol})`, `Open Alerts (${symbol})`)}
          </button>
          <button
            className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
            onClick={() => {
              const targetPrice =
                contextMenu.price ?? allKlinesRef.current[allKlinesRef.current.length - 1]?.close;
              if (targetPrice !== undefined && navigator.clipboard) {
                void navigator.clipboard.writeText(String(targetPrice));
                addToast({ title: tx("تم نسخ السعر", "Price copied"), description: String(targetPrice), type: "info", duration: 2000 });
              }
              setContextMenu(null);
            }}
          >
            {contextMenu.price !== undefined
              ? tx(`نسخ السعر (${contextMenu.price})`, `Copy Price (${contextMenu.price})`)
              : tx("نسخ آخر سعر", "Copy Last Price")}
          </button>
          <button
            className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text border-t border-border mt-1 pt-1.5"
            onClick={() => {
              setPriceScaleMode(priceScaleMode === "logarithm" ? "normal" : "logarithm");
              setContextMenu(null);
            }}
          >
            {priceScaleMode === "logarithm"
              ? tx("مقياس عادي", "Normal Scale")
              : tx("مقياس لوغاريتمي", "Logarithmic Scale")}
          </button>
          <button
            className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
            onClick={() => {
              setPriceScaleMode(priceScaleMode === "percentage" ? "normal" : "percentage");
              setContextMenu(null);
            }}
          >
            {priceScaleMode === "percentage"
              ? tx("مقياس عادي", "Normal Scale")
              : tx("مقياس النسبة %", "Percent Scale")}
          </button>
          <button
            className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
            onClick={() => {
              setDrawingsVisible(!drawingsVisible);
              setContextMenu(null);
            }}
          >
            {drawingsVisible ? tx("إخفاء الرسومات", "Hide Drawings") : tx("إظهار الرسومات", "Show Drawings")}
          </button>
          <button
            className="w-full text-start px-3 py-1.5 hover:bg-surface-2 text-text"
            onClick={() => {
              chartRef.current?.scrollToRealTime(200);
              setContextMenu(null);
            }}
          >
            {tx("إعادة ضبط العرض", "Reset Chart View")}
          </button>
        </div>
      )}
      {loadError && (
        <div className="absolute inset-0 flex items-center justify-center p-4 pointer-events-none">
          <div className="pointer-events-auto max-w-sm rounded-xl border border-red-500/40 bg-surface/95 backdrop-blur px-4 py-3 text-center text-xs text-red-400 shadow-lg">
            {loadError}
          </div>
        </div>
      )}
    </div>
  );
};
