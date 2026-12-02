"use client";

import * as React from "react";
import {
  fetchKlines,
  klineWsUrl,
  type Kline,
} from "@mersadx/shared";

const CHART_ID = "mersadx-chart";

type KLineChartAdapterProps = {
  symbol: string;
  interval: string;
  height?: number;
  width?: number;
};

const toChartData = (klines: Kline[]) =>
  klines.map((k) => ({
    timestamp: k.openTime,
    open: k.open,
    high: k.high,
    low: k.low,
    close: k.close,
    volume: k.volume,
  }));

export const KLineChartAdapter: React.FC<KLineChartAdapterProps> = ({
  symbol,
  interval,
  height = 600,
  width,
}) => {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const chartRef = React.useRef<any>(null);
  const wsRef = React.useRef<WebSocket | null>(null);
  const disposeRef = React.useRef<(() => void) | null>(null);

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    let chart: any = null;
    let ws: WebSocket | null = null;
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

      chartRef.current = chart;

      const periodMap: Record<string, { type: "minute" | "hour" | "day" | "week"; span: number }> = {
        "1m": { type: "minute", span: 1 },
        "5m": { type: "minute", span: 5 },
        "15m": { type: "minute", span: 15 },
        "1h": { type: "hour", span: 1 },
        "4h": { type: "hour", span: 4 },
        "1d": { type: "day", span: 1 },
        "1w": { type: "week", span: 1 },
      };
      const period = periodMap[interval] ?? { type: "hour", span: 1 };

      chart.setSymbol({ pricePrecision: 2, volumePrecision: 8 } as any);
      chart.setPeriod(period);

      chart.setDataLoader({
        getBars: async (params: any) => {
          const { type, timestamp, callback } = params;
          try {
            if (type === "init") {
              const klines = await fetchKlines(symbol, interval, 500);
              callback(toChartData(klines));
            } else if (type === "backward") {
              const endTime = timestamp ? timestamp - 1 : undefined;
              const klines = endTime
                ? await fetchKlines(symbol, interval, 500, endTime)
                : await fetchKlines(symbol, interval, 500);
              callback(toChartData(klines), { backward: true });
            } else if (type === "forward") {
              const klines = await fetchKlines(symbol, interval, 500);
              callback(toChartData(klines), { forward: true });
            } else {
              callback([]);
            }
          } catch {
            callback([]);
          }
        },
        subscribeBar: (params: any) => {
          const { callback } = params;
          const wsUrl = klineWsUrl(symbol, interval);
          ws = new WebSocket(wsUrl);
          wsRef.current = ws;

          ws.onmessage = (event: MessageEvent) => {
            try {
              const msg = JSON.parse(event.data) as { k: { x: boolean; t: number; o: string; h: string; l: string; c: string; v: string } };
              if (msg.k.x) {
                callback({
                  timestamp: msg.k.t,
                  open: Number(msg.k.o),
                  high: Number(msg.k.h),
                  low: Number(msg.k.l),
                  close: Number(msg.k.c),
                  volume: Number(msg.k.v),
                });
              }
            } catch {
              // ignore malformed frames
            }
          };
        },
        unsubscribeBar: () => {
          if (ws) {
            ws.close();
            ws = null;
            wsRef.current = null;
          }
        },
      });

      chart.resize();
      chart.scrollToRealTime();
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
      if (ws) {
        ws.close();
        wsRef.current = null;
      }
      chartRef.current = null;
    };
  }, [symbol, interval, height, width]);

  return (
    <div
      ref={containerRef}
      id={CHART_ID}
      style={{ width: width ?? "100%", height }}
      dir="ltr"
    />
  );
};
