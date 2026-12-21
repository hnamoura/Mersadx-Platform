"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { fetchUnifiedKlines } from "@/lib/market-data";
import { computeScreenerTA } from "@/lib/screener-ta";
import { useLocale } from "@/lib/locale";

interface TechnicalGaugeProps {
  symbol: string;
}

const GAUGE_TFS = ["15m", "1h", "4h", "1d"] as const;

export const TechnicalGauge: React.FC<TechnicalGaugeProps> = ({ symbol }) => {
  const { tx } = useLocale();
  const [tf, setTf] = React.useState<(typeof GAUGE_TFS)[number]>("1h");
  const [expanded, setExpanded] = React.useState(false);

  const barsQuery = useQuery({
    queryKey: ["tech-gauge", symbol, tf],
    queryFn: () => fetchUnifiedKlines(symbol, tf, 220),
    staleTime: 60_000,
    retry: 1,
  });

  const ta = React.useMemo(() => {
    const bars = barsQuery.data?.klines ?? [];
    if (bars.length < 24) return null;
    return computeScreenerTA(bars);
  }, [barsQuery.data]);

  const counts = React.useMemo(() => {
    let buy = 0;
    let neutral = 0;
    let sell = 0;
    for (const r of ta?.signalBreakdown ?? []) {
      if (r.signal === "buy") buy++;
      else if (r.signal === "sell") sell++;
      else neutral++;
    }
    return { buy, neutral, sell };
  }, [ta]);

  const angleDeg = React.useMemo(() => {
    if (!ta) return 0;
    const norm = Math.max(-100, Math.min(100, ta.score)) / 100;
    return norm * 72;
  }, [ta]);

  const labelText = !ta
    ? tx("محايد", "Neutral")
    : ta.rating === "strong_buy"
      ? tx("شراء قوي", "Strong Buy")
      : ta.rating === "buy"
        ? tx("شراء", "Buy")
        : ta.rating === "strong_sell"
          ? tx("بيع قوي", "Strong Sell")
          : ta.rating === "sell"
            ? tx("بيع", "Sell")
            : tx("محايد", "Neutral");

  const labelColor = !ta
    ? "text-muted"
    : ta.rating.includes("buy")
      ? "text-up"
      : ta.rating.includes("sell")
        ? "text-down"
        : "text-amber-400";

  return (
    <div className="pt-3 border-t border-border space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-xs font-semibold text-muted">
          {tx("المقياس الفني الشامل", "Technical Gauge")}
        </h3>
        <div className="flex items-center gap-0.5 rounded border border-border bg-surface p-0.5">
          {GAUGE_TFS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTf(t)}
              className={`px-1.5 py-0.5 rounded text-xs font-mono ${
                tf === t ? "bg-accent text-white" : "text-muted hover:text-text"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      <div className="flex flex-col items-center rounded-xl border border-border bg-surface p-3">
        <svg viewBox="0 0 180 105" className="w-44 h-26">
          <path d="M 20 90 A 70 70 0 0 1 48 34" fill="none" stroke="#ef4444" strokeWidth="10" strokeLinecap="round" opacity="0.85" />
          <path d="M 52 31 A 70 70 0 0 1 76 21" fill="none" stroke="#f97316" strokeWidth="10" opacity="0.85" />
          <path d="M 80 20 A 70 70 0 0 1 100 20" fill="none" stroke="#94a3b8" strokeWidth="10" opacity="0.8" />
          <path d="M 104 21 A 70 70 0 0 1 128 31" fill="none" stroke="#4ade80" strokeWidth="10" opacity="0.85" />
          <path d="M 132 34 A 70 70 0 0 1 160 90" fill="none" stroke="#22c55e" strokeWidth="10" strokeLinecap="round" opacity="0.9" />
          <g transform={`translate(90, 90) rotate(${angleDeg})`}>
            <line x1="0" y1="0" x2="0" y2="-56" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className="text-text" />
            <circle cx="0" cy="0" r="5" fill="#7c3aed" />
          </g>
        </svg>

        <div className={`text-sm font-bold ${labelColor}`}>{labelText}</div>

        <div className="w-full grid grid-cols-3 gap-1 text-center text-xs font-mono mt-2 pt-2 border-t border-border/60">
          <div>
            <div className="text-down font-bold">{counts.sell}</div>
            <div className="text-muted font-sans">{tx("بيع", "Sell")}</div>
          </div>
          <div>
            <div className="text-text font-bold">{counts.neutral}</div>
            <div className="text-muted font-sans">{tx("محايد", "Neutral")}</div>
          </div>
          <div>
            <div className="text-up font-bold">{counts.buy}</div>
            <div className="text-muted font-sans">{tx("شراء", "Buy")}</div>
          </div>
        </div>
      </div>

      {ta && (
        <div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="w-full text-xs text-accent hover:underline text-center py-0.5"
          >
            {expanded ? tx("إخفاء جدول المؤشرات", "Hide Breakdown") : tx("عرض تفصيل المؤشرات", "Show Indicator Table")} ({ta.signalBreakdown.length})
          </button>
          {expanded && (
            <div className="mt-1.5 rounded-lg border border-border bg-surface divide-y divide-border/50 text-xs font-mono max-h-44 overflow-y-auto">
              {ta.signalBreakdown.map((row) => (
                <div key={row.name} className="px-2 py-1 flex items-center justify-between gap-2">
                  <span className="text-text truncate">{row.name}</span>
                  <span className="text-muted">{row.value}</span>
                  <span
                    className={`font-sans font-semibold ${
                      row.signal === "buy" ? "text-up" : row.signal === "sell" ? "text-down" : "text-muted"
                    }`}
                  >
                    {row.signal === "buy" ? tx("شراء", "Buy") : row.signal === "sell" ? tx("بيع", "Sell") : tx("محايد", "Neutral")}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
