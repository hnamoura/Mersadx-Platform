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
import {
  fetchMarketOhlcv,
  marketCandleToKline,
} from "@/lib/market-data";
import type { ChartType } from "@/lib/store";

const CHART_ID = "mersadx-chart";

type KLineChartAdapterProps = {
  symbol: string;
  interval: string;
  chartType: ChartType;
  height?: number;
  width?: number;
  onChartReady?: (chart: any) => void;
};

type CandleType = "candle_solid" | "candle_stroke" | "candle_up_stroke" | "candle_down_stroke" | "ohlc" | "area";

const CANDLE_TYPE_MAP: Record<ChartType, CandleType> = {
  "candles": "candle_solid",
  "hollow-candles": "candle_stroke",
  "ohlc": "ohlc",
  "area": "area",
  "line": "candle_solid",
  "heikin-ashi": "candle_solid",
};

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
  }));
}

function connectWithBackoff(
  url: string,
  onMessage: (data: any) => void,
  onClose: () => void,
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
      onClose();
      if (!active) return;
      reconnectTimer = setTimeout(() => {
        delay = Math.min(delay * 2, maxDelayMs);
        connect();
      }, delay);
    };

    ws.onerror = () => {
      // silent; onclose will trigger reconnect
    };
  };

  connect();

  return () => {
    active = false;
    if (reconnectTimer) clearTimeout(reconnectTimer);
    if (ws) ws.close();
  };
}

export const KLineChartAdapter: React.FC<KLineChartAdapterProps> = ({
  symbol,
  interval,
  chartType,
  height = 600,
  width,
  onChartReady,
}) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<any>(null);
  const disposeRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let chart: any = null;
    let disposed = false;

    (async () => {
      const { init, dispose } = await import("klinecharts");
      if (disposed) return;

      disposeRef.current = () => {
        try {
          dispose(el);
        } catch {
          // ignore
        }
      };

      chart = init(el, {
        layout: {
          yAxis: {
            position: "right",
          },
        },
      });
      if (!chart) return;

      // Expose chart instance on DOM element for image export
      (el as any).__chartInstance = chart;

      chartRef.current = chart;

      const periodMap: Record<string, { type: "minute" | "hour" | "day" | "week" | "month"; span: number }> = {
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

      const delayed = isDelayedSymbol(symbol);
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

      chart.setSymbol({ pricePrecision: 2, volumePrecision: 8 } as any);
      chart.setPeriod(period);

      const candleType = CANDLE_TYPE_MAP[chartType];
      chart.store.setStyles({
        candle: {
          type: candleType,
        } as any,
      });

      chart.setDataLoader({
        getBars: async (params: any) => {
          const { type, timestamp, callback } = params;
          try {
            let klines: Kline[];
            if (type === "init") {
              klines = await loadKlines();
            } else if (type === "backward") {
              const endTime = timestamp ? timestamp - 1 : undefined;
              klines = await loadKlines(endTime);
              callback(toChartData(chartType === "heikin-ashi" ? toHeikinAshi(klines) : klines), { backward: true });
              return;
            } else if (type === "forward") {
              klines = await loadKlines();
            } else {
              callback([]);
              return;
            }
            callback(toChartData(chartType === "heikin-ashi" ? toHeikinAshi(klines) : klines));
          } catch {
            callback([]);
          }
        },
        subscribeBar: (params: any) => {
          // Delayed (non-crypto) symbols have no live stream — the chart simply
          // shows the cached snapshot served by the market proxy.
          if (delayed) return;
          const { callback } = params;
          const wsUrl = klineWsUrl(symbol, interval);

          const cleanup = connectWithBackoff(
            wsUrl,
            (msg: any) => {
              const k = msg.k;
              if (!k || !k.x) return;
              const tick = {
                timestamp: k.t,
                open: Number(k.o),
                high: Number(k.h),
                low: Number(k.l),
                close: Number(k.c),
                volume: Number(k.v),
              };
              callback(tick);
            },
            () => {
              // WS closed; chart will show stale data until reconnect
            }
          );

          (chart as any).__wsCleanup = cleanup;
        },
        unsubscribeBar: () => {
          const cleanup = (chart as any).__wsCleanup;
          if (cleanup) cleanup();
        },
      });

      chart.resize();
      chart.scrollToRealTime();

      onChartReady?.(chart);
    })();

    return () => {
      disposed = true;
      if (chart) {
        try {
          disposeRef.current?.();
        } catch {
          // ignore
        }
      }
      chartRef.current = null;
    };
  }, [symbol, interval, chartType, height, width, onChartReady]);

  React.useEffect(() => {
    if (chartRef.current) {
      const candleType = CANDLE_TYPE_MAP[chartType];
      chartRef.current.store.setStyles({
        candle: {
          type: candleType,
        } as any,
      });
    }
  }, [chartType]);

  return (
    <div
      ref={containerRef}
      id={CHART_ID}
      style={{ width: width ?? "100%", height }}
      dir="ltr"
    />
  );
};
