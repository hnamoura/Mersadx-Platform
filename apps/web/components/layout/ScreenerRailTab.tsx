"use client";

import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { formatAssetPrice, formatSignedPercent } from "@mersadx/shared";
import { AssetIcon } from "@/components/ui/AssetIcon";
import { useLocale } from "@/lib/locale";
import { fetchMarketQuotes } from "@/lib/market-data";

export interface ScreenerRailRow {
  symbol: string;
  lastPrice: number;
  priceChangePercent: number;
  quoteVolume: number;
  delayed?: boolean;
}

interface ScreenerRailTabProps {
  allTickers: ScreenerRailRow[];
  activeSymbol: string;
  setSymbol: (symbol: string) => void;
  onCloseMobile?: () => void;
}

const DELAYED_CLASSES = ["forex", "us", "metals", "indices", "egx", "tadawul"] as const;

export const ScreenerRailTab: React.FC<ScreenerRailTabProps> = ({
  allTickers,
  activeSymbol,
  setSymbol,
  onCloseMobile,
}) => {
  const { tx } = useLocale();
  const [screenerFilter, setScreenerFilter] = React.useState<"all" | "gainers" | "losers">("all");
  const [screenerQuery, setScreenerQuery] = React.useState("");

  const { data: screenerDelayedRows = [] } = useQuery<ScreenerRailRow[]>({
    queryKey: ["rail-screener-delayed-quotes"],
    staleTime: 60_000,
    queryFn: async () => {
      const merged: ScreenerRailRow[] = [];
      for (const cls of DELAYED_CLASSES) {
        try {
          const rows = await fetchMarketQuotes(cls);
          for (const q of rows) {
            merged.push({
              symbol: q.symbol,
              lastPrice: q.price,
              priceChangePercent: q.changePercent,
              quoteVolume: q.volume,
              delayed: true,
            });
          }
        } catch {
          // ignore offline API
        }
      }
      return merged;
    },
  });

  const rows = React.useMemo(() => {
    const q = screenerQuery.trim().toLowerCase();
    return [...allTickers, ...screenerDelayedRows]
      .filter((t) => !q || t.symbol.toLowerCase().includes(q))
      .filter((t) =>
        screenerFilter === "gainers"
          ? t.priceChangePercent > 0
          : screenerFilter === "losers"
          ? t.priceChangePercent < 0
          : true
      )
      .sort((a, b) =>
        screenerFilter === "gainers"
          ? b.priceChangePercent - a.priceChangePercent
          : screenerFilter === "losers"
          ? a.priceChangePercent - b.priceChangePercent
          : b.quoteVolume - a.quoteVolume
      )
      .slice(0, 50);
  }, [allTickers, screenerDelayedRows, screenerFilter, screenerQuery]);

  return (
    <div className="flex-1 flex flex-col overflow-hidden text-xs space-y-2">
      <div className="flex items-center gap-1">
        {(
          [
            { id: "all", ar: "الأكثر تداولاً", en: "Volume" },
            { id: "gainers", ar: "رابحون", en: "Gainers" },
            { id: "losers", ar: "خاسرون", en: "Losers" },
          ] as const
        ).map((f) => (
          <button
            key={f.id}
            type="button"
            onClick={() => setScreenerFilter(f.id)}
            className={`flex-1 py-1 rounded border text-xs ${
              screenerFilter === f.id
                ? "border-accent bg-accent/15 text-accent font-medium"
                : "border-border bg-surface-2 text-muted hover:text-text"
            }`}
          >
            {tx(f.ar, f.en)}
          </button>
        ))}
      </div>
      <input
        type="text"
        value={screenerQuery}
        onChange={(e) => setScreenerQuery(e.target.value)}
        placeholder={tx("تصفية الرمز…", "Filter symbol…")}
        className="w-full rounded border border-border bg-surface-2 px-2 py-1 text-xs outline-none focus:border-accent"
      />
      <div className="flex-1 overflow-y-auto divide-y divide-border/50">
        {rows.map((t) => (
          <button
            key={t.symbol}
            type="button"
            onClick={() => {
              setSymbol(t.symbol);
              onCloseMobile?.();
            }}
            className={`w-full py-1.5 px-1.5 flex items-center justify-between hover:bg-surface-2 text-xs font-mono ${
              t.symbol === activeSymbol ? "bg-accent/10 text-accent" : "text-text"
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0 max-w-[105px]">
              <AssetIcon symbol={t.symbol} size={16} />
              <span className="font-semibold truncate">{t.symbol}</span>
            </span>
            <span dir="ltr" className="text-muted">
              {formatAssetPrice(t.lastPrice, t.symbol)}
            </span>
            <span dir="ltr" className={t.priceChangePercent >= 0 ? "text-up" : "text-down"}>
              {formatSignedPercent(t.priceChangePercent)}
            </span>
          </button>
        ))}
      </div>
    </div>
  );
};
