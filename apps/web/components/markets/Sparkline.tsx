"use client";

import * as React from "react";
import { fetchUnifiedKlines } from "@/lib/market-data";

const cache = new Map<string, { data: number[]; ts: number }>();

export const Sparkline: React.FC<{ symbol: string; compact?: boolean; trendHint?: number }> = ({
  symbol,
  compact = false,
  trendHint,
}) => {
  const hostRef = React.useRef<HTMLDivElement>(null);
  const [inView, setInView] = React.useState(false);
  const [points, setPoints] = React.useState<number[] | null>(() => {
    const cached = cache.get(symbol);
    return cached && Date.now() - cached.ts < 60000 ? cached.data : null;
  });

  React.useEffect(() => {
    const el = hostRef.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setInView(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: "120px" }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [symbol]);

  React.useEffect(() => {
    if (!inView) return;
    let active = true;
    const cached = cache.get(symbol);
    if (cached && Date.now() - cached.ts < 60000) {
      setPoints(cached.data);
      return;
    }
    (async () => {
      try {
        const { klines } = await fetchUnifiedKlines(symbol, "1h", 40);
        const closes = klines.slice(-40).map((k) => k.close);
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
  }, [symbol, inView]);

  const width = compact ? 44 : 64;
  const height = compact ? 16 : 20;

  if (!points || points.length < 2) {
    if (compact) {
      const up = (trendHint ?? 0) >= 0;
      const stroke = up ? "text-up" : "text-down";
      const d = up
        ? "M1,13 L11,10 L21,11 L32,6 L43,3"
        : "M1,4 L11,7 L21,6 L32,11 L43,13";
      return (
        <div ref={hostRef} className="w-[44px] h-[16px] shrink-0 overflow-hidden" aria-hidden="true">
          <svg width={width} height={height} className={`${stroke} opacity-70`} style={{ display: "block" }}>
            <path d={d} fill="none" stroke="currentColor" strokeWidth={1.25} strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </div>
      );
    }
    return <div ref={hostRef} className="w-[96px] h-[20px] rounded bg-surface-2/40" aria-hidden="true" />;
  }

  const min = Math.min(...points);
  const max = Math.max(...points);
  const range = max - min || 1;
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
  const isUp = last >= first;
  const direction = isUp ? "text-up" : "text-down";
  const pct = first !== 0 ? ((last - first) / first) * 100 : 0;
  const gradId = `spk-${compact ? "c-" : ""}${symbol.replace(/[^a-zA-Z0-9]/g, "")}`;
  const areaPath = `${path} L${width},${height} L0,${height} Z`;

  if (compact) {
    return (
      <div ref={hostRef} className="w-[44px] h-[16px] shrink-0 overflow-hidden" aria-hidden="true">
        <svg width={width} height={height} className={direction} style={{ display: "block" }}>
          <path
            d={path}
            fill="none"
            stroke="currentColor"
            strokeWidth={1.3}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    );
  }

  return (
    <div ref={hostRef} className="flex items-center gap-1.5">
      <svg width={width} height={height} className={direction} style={{ display: "block" }}>
        <defs>
          <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
            <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={areaPath} fill={`url(#${gradId})`} />
        <path
          d={path}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.35}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span dir="ltr" className={`text-xs font-mono ${direction}`}>
        {pct >= 0 ? "+" : ""}{pct.toFixed(1)}%
      </span>
    </div>
  );
};
