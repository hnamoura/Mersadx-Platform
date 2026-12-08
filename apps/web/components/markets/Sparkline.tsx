"use client";

import * as React from "react";
import { fetchKlineChartPoints, detectAssetClass, isDelayedSymbol } from "@mersadx/shared";
import { fetchMarketOhlcv } from "@/lib/market-data";

const cache = new Map<string, { data: number[]; ts: number }>();

export const Sparkline: React.FC<{ symbol: string }> = ({ symbol }) => {
  const [points, setPoints] = React.useState<number[] | null>(null);

  React.useEffect(() => {
    let active = true;
    const cached = cache.get(symbol);
    if (cached && Date.now() - cached.ts < 60000) {
      setPoints(cached.data);
      return;
    }
    (async () => {
      try {
        let closes: number[] = [];
        if (isDelayedSymbol(symbol)) {
          const assetClass = detectAssetClass(symbol);
          if (assetClass !== "crypto") {
            const candles = await fetchMarketOhlcv(symbol, "1d", assetClass);
            closes = candles.slice(-40).map((c) => c.close);
          }
        } else {
          const klines = await fetchKlineChartPoints(symbol, "1h", 40);
          closes = klines.map((k) => k.close);
        }
        if (active && closes.length >= 2) {
          cache.set(symbol, { data: closes, ts: Date.now() });
          setPoints(closes);
        }
      } catch {
        // silent
      }
    })();
    return () => {
      active = false;
    };
  }, [symbol]);

  if (!points || points.length < 2) return null;

  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;

  const width = 64;
  const height = 20;
  const step = width / (points.length - 1);

  const path = points
    .map((p, i) => {
      const x = i * step;
      const y = height - ((p - min) / range) * height;
      return (i === 0 ? "M" : "L") + x + "," + y;
    })
    .join("");

  const last = points[points.length - 1];
  const first = points[0];
  const direction = last >= first ? "text-up" : "text-down";

  return (
    <div className="flex items-center gap-1">
      <svg width={width} height={height} className="text-muted" style={{ display: "block" }}>
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth={1}
          className="opacity-60"
        />
      </svg>
      <span dir="ltr" className={`text-[10px] font-mono ${direction}`}>
        {((last - first) / first) * 100 >= 0 ? "+" : ""}{(((last - first) / first) * 100).toFixed(1)}%
      </span>
    </div>
  );
};
