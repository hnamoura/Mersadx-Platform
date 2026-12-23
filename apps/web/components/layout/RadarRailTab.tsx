"use client";

import * as React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  Flame,
  Radar,
  RefreshCw,
  Zap,
} from "lucide-react";
import { formatAssetPrice, formatSignedPercent } from "@mersadx/shared";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { useLocale } from "@/lib/locale";
import { fetchUnifiedKlines } from "@/lib/market-data";
import {
  detectFundingRadarSignals,
  detectTechnicalRadarSignals,
  fetchBinanceFundingRates,
  mergeAndSortRadarSignals,
  selectTopLiquidUsdtSymbols,
  type RadarSignal,
  type RadarSignalKind,
  type RadarTickerSummary,
  type RadarTimeframe,
} from "@/lib/market-radar";

interface RadarRailTabProps {
  allTickers: RadarTickerSummary[];
  activeSymbol: string;
  setSymbol: (symbol: string) => void;
  onCloseMobile?: () => void;
}

const TIMEFRAMES: readonly RadarTimeframe[] = ["15m", "1h", "4h"];

const KIND_META: Record<
  RadarSignalKind,
  { ar: string; en: string; badgeCls: string; icon: React.ElementType }
> = {
  rvol: {
    ar: "حجم نسبي",
    en: "RVOL",
    badgeCls: "bg-sky-500/15 text-sky-400 border-sky-500/30",
    icon: Activity,
  },
  squeeze: {
    ar: "ضغط سعري",
    en: "Squeeze",
    badgeCls: "bg-violet-500/15 text-violet-400 border-violet-500/30",
    icon: Zap,
  },
  breakout: {
    ar: "اختراق",
    en: "Breakout",
    badgeCls: "bg-up/15 text-up border-up/30",
    icon: ArrowUpRight,
  },
  funding: {
    ar: "تمويل",
    en: "Funding",
    badgeCls: "bg-amber-500/15 text-amber-400 border-amber-500/30",
    icon: Flame,
  },
};

export const RadarRailTab: React.FC<RadarRailTabProps> = ({
  allTickers,
  activeSymbol,
  setSymbol,
  onCloseMobile,
}) => {
  const { tx, dir } = useLocale();
  const queryClient = useQueryClient();
  const [timeframe, setTimeframe] = React.useState<RadarTimeframe>("1h");
  const [category, setCategory] = React.useState<"all" | RadarSignalKind>("all");

  const topSymbols = React.useMemo(
    () => selectTopLiquidUsdtSymbols(allTickers, 16),
    [allTickers]
  );

  const tickerMap = React.useMemo(() => {
    const map = new Map<string, RadarTickerSummary>();
    for (const t of allTickers) map.set(t.symbol, t);
    return map;
  }, [allTickers]);

  // Stable key list so tiny WebSocket price ticks don't re-trigger the OHLCV scan
  const scanKeyList = React.useMemo(
    () => topSymbols.map((t) => t.symbol).join(","),
    [topSymbols]
  );

  const {
    data: taSignals = [],
    isFetching: taFetching,
    dataUpdatedAt: taUpdatedAt,
  } = useQuery<RadarSignal[]>({
    queryKey: ["radar-ta-scan", timeframe],
    enabled: topSymbols.length > 0,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    queryFn: async () => {
      const targets = scanKeyList ? scanKeyList.split(",") : [];
      const detectedAt = Date.now();
      const collected: RadarSignal[] = [];

      // Concurrency-limited batch of 4
      const BATCH_SIZE = 4;
      for (let i = 0; i < targets.length; i += BATCH_SIZE) {
        const batch = targets.slice(i, i + BATCH_SIZE);
        const results = await Promise.allSettled(
          batch.map(async (sym) => {
            const res = await fetchUnifiedKlines(sym, timeframe, 80);
            const bars = res.klines.map((k) => ({
              open: k.open,
              high: k.high,
              low: k.low,
              close: k.close,
              volume: k.volume,
              timestamp: k.openTime,
            }));
            return detectTechnicalRadarSignals(sym, bars, tickerMap.get(sym), detectedAt);
          })
        );
        for (const r of results) {
          if (r.status === "fulfilled") collected.push(...r.value);
        }
      }
      return mergeAndSortRadarSignals(collected);
    },
  });

  const {
    data: fundingSignals = [],
    isFetching: fundingFetching,
    dataUpdatedAt: fundingUpdatedAt,
  } = useQuery<RadarSignal[]>({
    queryKey: ["radar-binance-funding"],
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const rows = await fetchBinanceFundingRates(signal);
      if (rows.length === 0) return [];
      return detectFundingRadarSignals(rows, tickerMap, Date.now());
    },
  });

  const allSignals = React.useMemo(
    () => mergeAndSortRadarSignals([...taSignals, ...fundingSignals]),
    [taSignals, fundingSignals]
  );

  const filteredSignals = React.useMemo(() => {
    if (category === "all") return allSignals;
    return allSignals.filter((s) => s.kind === category);
  }, [allSignals, category]);

  const counts = React.useMemo(() => {
    const c: Record<RadarSignalKind, number> = { rvol: 0, squeeze: 0, breakout: 0, funding: 0 };
    for (const s of allSignals) c[s.kind] += 1;
    return c;
  }, [allSignals]);

  const isFetching = taFetching || fundingFetching;
  const lastUpdated = Math.max(taUpdatedAt || 0, fundingUpdatedAt || 0);

  const handleRefresh = () => {
    void queryClient.invalidateQueries({ queryKey: ["radar-ta-scan", timeframe] });
    void queryClient.invalidateQueries({ queryKey: ["radar-binance-funding"] });
  };

  return (
    <div dir={dir} data-testid="radar-rail-tab" className="flex-1 flex flex-col overflow-hidden text-xs space-y-2">
      {/* Header controls: timeframe + refresh */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1">
          {TIMEFRAMES.map((tf) => (
            <button
              key={tf}
              type="button"
              onClick={() => setTimeframe(tf)}
              className={`px-2 py-1 rounded-md text-[11px] font-mono transition-colors ${
                timeframe === tf ? "glass-chip-active font-semibold" : "glass-chip"
              }`}
            >
              {tf}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          {lastUpdated > 0 && (
            <span dir="ltr" className="text-[10px] font-mono tabular-nums text-muted">
              {new Date(lastUpdated).toLocaleTimeString("en-GB", {
                hour: "2-digit",
                minute: "2-digit",
              })}
            </span>
          )}
          <button
            type="button"
            onClick={handleRefresh}
            disabled={isFetching}
            aria-label={tx("تحديث الرادار", "Refresh Radar")}
            title={tx("تحديث الرادار", "Refresh Radar")}
            className="w-6 h-6 rounded-md glass-chip flex items-center justify-center disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isFetching ? "animate-spin text-accent" : ""}`} />
          </button>
        </div>
      </div>

      {/* Category filter chips */}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          onClick={() => setCategory("all")}
          className={`px-2 py-0.5 rounded-md text-[11px] transition-colors ${
            category === "all" ? "glass-chip-active font-medium" : "glass-chip"
          }`}
        >
          {tx("الكل", "All")} ({allSignals.length})
        </button>
        {(["rvol", "squeeze", "breakout", "funding"] as const).map((k) => {
          const meta = KIND_META[k];
          return (
            <button
              key={k}
              type="button"
              onClick={() => setCategory(k)}
              className={`px-2 py-0.5 rounded-md text-[11px] transition-colors ${
                category === k ? "glass-chip-active font-medium" : "glass-chip"
              }`}
            >
              {tx(meta.ar, meta.en)} ({counts[k]})
            </button>
          );
        })}
      </div>

      {/* Signal list */}
      <div className="flex-1 overflow-y-auto space-y-1.5 pe-0.5">
        {isFetching && allSignals.length === 0 ? (
          <div className="space-y-1.5 pt-1">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="h-16 rounded-lg glass-surface animate-pulse" />
            ))}
          </div>
        ) : filteredSignals.length === 0 ? (
          <div
            data-testid="radar-empty-state"
            className="rounded-xl glass-surface p-4 text-center space-y-1.5 text-muted"
          >
            <Radar className="w-5 h-5 mx-auto opacity-60" />
            <p className="text-xs font-medium text-text">
              {tx("لا توجد إشارات استثنائية حالياً", "No active anomalies detected")}
            </p>
            <p className="text-[11px]">
              {tx(
                `تم فحص أعلى ${topSymbols.length} أزواج سيولة على إطار ${timeframe}.`,
                `Scanned top ${topSymbols.length} liquid pairs on ${timeframe}.`
              )}
            </p>
          </div>
        ) : (
          filteredSignals.map((sig) => {
            const meta = KIND_META[sig.kind];
            const KindIcon = sig.kind === "breakout" && sig.direction === "bear" ? ArrowDownRight : meta.icon;
            const isSelected = activeSymbol === sig.symbol;

            return (
              <button
                key={sig.id}
                type="button"
                data-testid={`radar-signal-${sig.id}`}
                onClick={() => {
                  setSymbol(sig.symbol);
                  onCloseMobile?.();
                }}
                className={`w-full text-start rounded-lg glass-surface p-2.5 space-y-1.5 border transition-colors ${
                  isSelected
                    ? "border-accent bg-accent/10"
                    : "border-border/50 hover:border-accent/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 min-w-0">
                    <AssetIcon symbol={sig.symbol} size={18} />
                    <span className="font-mono font-bold text-text truncate">{sig.symbol}</span>
                    {sig.severity === "high" && (
                      <span className="w-1.5 h-1.5 rounded-full bg-amber-400 shrink-0" title={tx("أهمية عالية", "High severity")} />
                    )}
                  </div>
                  <div className="text-end shrink-0" dir="ltr">
                    <div className="font-mono font-semibold tabular-nums text-text">
                      {sig.price > 0 ? formatAssetPrice(sig.price, sig.symbol) : "—"}
                    </div>
                    <div
                      className={`text-[10px] font-mono tabular-nums ${
                        sig.changePct >= 0 ? "text-up" : "text-down"
                      }`}
                    >
                      {formatSignedPercent(sig.changePct)}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1">
                  <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[10px] font-medium ${meta.badgeCls}`}>
                    <KindIcon className="w-3 h-3" />
                    <span>{tx(meta.ar, meta.en)}</span>
                  </span>
                  <span dir="ltr" className="px-1.5 py-0.5 rounded bg-surface/60 border border-border/50 font-mono text-[10px] tabular-nums text-text">
                    {sig.metricLabel}
                  </span>
                  {sig.cryptoOnly && (
                    <span
                      data-testid="radar-crypto-only-badge"
                      className="px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-400 text-[10px] font-medium"
                    >
                      {tx("كريبتو فقط", "Crypto-Only")}
                    </span>
                  )}
                </div>

                <p className="text-[11px] text-muted leading-snug">
                  {tx(sig.detailAr, sig.detailEn)}
                </p>
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
