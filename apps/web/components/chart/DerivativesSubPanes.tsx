"use client";

import * as React from "react";
import { Activity, X } from "lucide-react";
import {
  fetchDerivativesHistory,
  type DerivativesHistoryMetric,
  type DerivativesHistoryPoint,
} from "@/lib/market-data";
import { useLocale } from "@/lib/locale";
import { formatCompactUsd, isDelayedSymbol } from "@mersadx/shared";

interface DerivativesSubPanesProps {
  symbol: string;
  timeframe: string;
}

const METRICS: Array<{
  id: DerivativesHistoryMetric;
  labelEn: string;
  labelAr: string;
  color: string;
}> = [
  { id: "oi", labelEn: "OI", labelAr: "الفائدة المفتوحة", color: "#3b82f6" },
  { id: "funding", labelEn: "Funding", labelAr: "التمويل", color: "#10b981" },
  { id: "ls", labelEn: "L/S", labelAr: "شراء/بيع", color: "#f59e0b" },
];

const PERIODS = ["15m", "1h", "4h", "1d"] as const;
type DerivPeriod = (typeof PERIODS)[number];

function mapTimeframeToPeriod(tf: string): DerivPeriod {
  if (tf === "1m" || tf === "3m" || tf === "5m" || tf === "15m") return "15m";
  if (tf === "30m" || tf === "1h" || tf === "2h") return "1h";
  if (tf === "4h" || tf === "6h" || tf === "12h") return "4h";
  return "1d";
}

function isPerpEligible(symbol: string): boolean {
  const clean = symbol.trim().toUpperCase();
  if (!clean || clean.includes("#") || isDelayedSymbol(clean)) return false;
  return /^[A-Z0-9]+USDT$/.test(clean);
}

function formatMetricValue(metric: DerivativesHistoryMetric, value: number): string {
  if (!Number.isFinite(value)) return "—";
  if (metric === "oi") return formatCompactUsd(value);
  if (metric === "funding") return `${value >= 0 ? "+" : ""}${(value * 100).toFixed(4)}%`;
  return `${value.toFixed(2)}×`;
}

export const DerivativesSubPanes: React.FC<DerivativesSubPanesProps> = ({ symbol, timeframe }) => {
  const { tx } = useLocale();
  const eligible = isPerpEligible(symbol);
  const [activeMetrics, setActiveMetrics] = React.useState<DerivativesHistoryMetric[]>([]);
  const [period, setPeriod] = React.useState<DerivPeriod>(() => mapTimeframeToPeriod(timeframe));
  const [seriesMap, setSeriesMap] = React.useState<
    Partial<Record<DerivativesHistoryMetric, DerivativesHistoryPoint[]>>
  >({});
  const [loadingMap, setLoadingMap] = React.useState<
    Partial<Record<DerivativesHistoryMetric, boolean>>
  >({});
  const [errorMap, setErrorMap] = React.useState<
    Partial<Record<DerivativesHistoryMetric, boolean>>
  >({});

  const toggleMetric = (m: DerivativesHistoryMetric) => {
    setActiveMetrics((prev) =>
      prev.includes(m) ? prev.filter((item) => item !== m) : [...prev, m]
    );
  };

  React.useEffect(() => {
    if (!eligible || activeMetrics.length === 0) return;
    const ctrl = new AbortController();
    let cancelled = false;

    for (const metric of activeMetrics) {
      setLoadingMap((prev) => ({ ...prev, [metric]: true }));
      setErrorMap((prev) => ({ ...prev, [metric]: false }));
      void fetchDerivativesHistory(symbol, metric, period, 120, ctrl.signal)
        .then((res) => {
          if (cancelled) return;
          setSeriesMap((prev) => ({ ...prev, [metric]: res.points ?? [] }));
        })
        .catch(() => {
          if (cancelled || ctrl.signal.aborted) return;
          setSeriesMap((prev) => ({ ...prev, [metric]: [] }));
          setErrorMap((prev) => ({ ...prev, [metric]: true }));
        })
        .finally(() => {
          if (cancelled) return;
          setLoadingMap((prev) => ({ ...prev, [metric]: false }));
        });
    }

    return () => {
      cancelled = true;
      ctrl.abort();
    };
  }, [eligible, symbol, period, activeMetrics]);

  if (!eligible) return null;

  return (
    <div
      data-testid="derivatives-subpanes"
      className="relative shrink-0 z-20 border-t border-border/70 bg-surface/95 backdrop-blur px-2.5 py-1 hidden md:block"
    >
      <div className="flex items-center justify-between gap-2 text-[11px]">
        <div className="flex items-center gap-1.5 min-w-0">
          <span className="inline-flex items-center gap-1 text-muted font-medium shrink-0">
            <Activity className="w-3 h-3 text-accent" />
            {tx("المشتقات:", "Perps:")}
          </span>
          {METRICS.map((m) => {
            const active = activeMetrics.includes(m.id);
            return (
              <button
                key={m.id}
                type="button"
                data-testid={`deriv-toggle-${m.id}`}
                aria-pressed={active}
                onClick={() => toggleMetric(m.id)}
                className={`px-2 py-0.5 rounded border font-mono transition-colors ${
                  active
                    ? "border-accent bg-accent/15 text-accent font-semibold"
                    : "border-border/70 bg-surface-2 text-muted hover:text-text"
                }`}
              >
                {tx(m.labelAr, m.labelEn)}
              </button>
            );
          })}
        </div>

        {activeMetrics.length > 0 && (
          <div className="flex items-center gap-1">
            {PERIODS.map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => setPeriod(p)}
                className={`px-1.5 py-0.5 rounded font-mono text-[10px] transition-colors ${
                  period === p
                    ? "bg-accent text-white"
                    : "text-muted hover:text-text bg-surface-2"
                }`}
              >
                {p}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setActiveMetrics([])}
              className="p-0.5 rounded text-muted hover:text-text"
              title={tx("إخفاء لوحات المشتقات", "Close derivatives sub-panes")}
              aria-label={tx("إخفاء لوحات المشتقات", "Close derivatives sub-panes")}
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        )}
      </div>

      {activeMetrics.length > 0 && (
        <div className="mt-1.5 space-y-1.5">
          {activeMetrics.map((metric) => {
            const meta = METRICS.find((m) => m.id === metric)!;
            const points = seriesMap[metric] ?? [];
            const loading = Boolean(loadingMap[metric]);
            const failed = Boolean(errorMap[metric]);
            const last = points.length > 0 ? points[points.length - 1].value : null;
            const first = points.length > 0 ? points[0].value : null;
            const deltaPct =
              metric !== "funding" && first !== null && last !== null && first !== 0
                ? ((last - first) / Math.abs(first)) * 100
                : null;

            return (
              <div
                key={metric}
                data-testid={`deriv-pane-${metric}`}
                className="rounded border border-border/60 bg-surface-2/60 px-2 py-1"
              >
                <div className="flex items-center justify-between text-[11px] font-mono mb-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold" style={{ color: meta.color }}>
                      {tx(meta.labelAr, meta.labelEn)}
                    </span>
                    <span className="text-muted text-[10px]">
                      {symbol.toUpperCase()} · {metric === "funding" ? "8h" : period}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    {last !== null && (
                      <span
                        dir="ltr"
                        className={`font-semibold ${
                          metric === "funding"
                            ? last >= 0
                              ? "text-up"
                              : "text-down"
                            : "text-text"
                        }`}
                      >
                        {formatMetricValue(metric, last)}
                      </span>
                    )}
                    {deltaPct !== null && (
                      <span
                        dir="ltr"
                        className={`text-[10px] ${deltaPct >= 0 ? "text-up" : "text-down"}`}
                      >
                        {deltaPct >= 0 ? "+" : ""}
                        {deltaPct.toFixed(2)}%
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => toggleMetric(metric)}
                      className="text-muted hover:text-text"
                      aria-label={`Remove ${metric}`}
                    >
                      <X className="w-3 h-3" />
                    </button>
                  </div>
                </div>

                {loading ? (
                  <div className="h-[52px] flex items-center justify-center text-[11px] text-muted">
                    {tx("جاري تحميل البيانات…", "Loading history…")}
                  </div>
                ) : failed || points.length === 0 ? (
                  <div className="h-[44px] flex items-center justify-center text-[11px] text-muted">
                    {tx(
                      "لا تتوفر بيانات تاريخية لهذا الزوج حالياً.",
                      "No historical series available for this pair."
                    )}
                  </div>
                ) : (
                  <MiniSeriesChart metric={metric} points={points} color={meta.color} />
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

function MiniSeriesChart({
  metric,
  points,
  color,
}: {
  metric: DerivativesHistoryMetric;
  points: DerivativesHistoryPoint[];
  color: string;
}) {
  const width = 640;
  const height = 52;
  const padY = 4;
  const vals = points.map((p) => p.value);

  if (metric === "funding") {
    const maxAbs = Math.max(1e-6, ...vals.map((v) => Math.abs(v)));
    const zeroY = height / 2;
    const barW = Math.max(1.5, width / Math.max(1, points.length) - 1);
    return (
      <svg
        viewBox={`0 0 ${width} ${height}`}
        preserveAspectRatio="none"
        className="w-full h-[52px] block"
      >
        <line
          x1="0"
          y1={zeroY}
          x2={width}
          y2={zeroY}
          stroke="currentColor"
          strokeOpacity="0.2"
          strokeDasharray="3 3"
        />
        {points.map((p, idx) => {
          const x = (idx / Math.max(1, points.length)) * width;
          const h = (Math.abs(p.value) / maxAbs) * (height / 2 - padY);
          const y = p.value >= 0 ? zeroY - h : zeroY;
          return (
            <rect
              key={`${p.time}-${idx}`}
              x={x}
              y={y}
              width={barW}
              height={Math.max(1, h)}
              fill={p.value >= 0 ? "#22c55e" : "#ef4444"}
              fillOpacity="0.82"
            />
          );
        })}
      </svg>
    );
  }

  const minV = Math.min(...vals);
  const maxV = Math.max(...vals);
  const span = Math.max(1e-9, maxV - minV);
  const coords = points.map((p, i) => {
    const x = points.length > 1 ? (i / (points.length - 1)) * width : width / 2;
    const y = padY + (1 - (p.value - minV) / span) * (height - padY * 2);
    return { x, y };
  });
  const linePts = coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(" ");
  const areaPts = `0,${height} ${linePts} ${width},${height}`;
  const refOneY =
    metric === "ls" && minV <= 1 && maxV >= 1
      ? padY + (1 - (1 - minV) / span) * (height - padY * 2)
      : null;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      className="w-full h-[52px] block"
    >
      {refOneY !== null && (
        <line
          x1="0"
          y1={refOneY}
          x2={width}
          y2={refOneY}
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeDasharray="4 4"
        />
      )}
      <polygon points={areaPts} fill={color} fillOpacity="0.14" />
      <polyline points={linePts} fill="none" stroke={color} strokeWidth="1.6" />
    </svg>
  );
}
