"use client";

import * as React from "react";
import { Info } from "lucide-react";
import { formatCompactUsd } from "@mersadx/shared";
import { useLocale } from "@/lib/locale";
import { AssetIcon } from "@/components/ui/AssetIcon";
import {
  CHARTABLE_DOMINANCE_SYMBOLS,
  formatDominanceDelta,
  formatDominancePct,
  type CryptoDominanceSnapshot,
  type DominanceTicker,
  type MarketCapTicker,
} from "@/lib/crypto-dominance";

const SIDEBAR_DOMINANCE_ORDER: readonly DominanceTicker[] = [
  "BTC.D",
  "ETH.D",
  "SOL.D",
  "USDT.D",
  "USDC.D",
  "BNB.D",
  "XRP.D",
  "STABLE.D",
  "OTHERS.D",
];

const SIDEBAR_CAP_ORDER: readonly MarketCapTicker[] = [
  "TOTAL",
  "TOTAL2",
  "TOTAL3",
  "OTHERS",
];

interface CryptoDominanceCardProps {
  snapshot: CryptoDominanceSnapshot | null | undefined;
  isLoading?: boolean;
  onOpenChart?: (symbol: string) => void;
}

export const CryptoDominanceCard: React.FC<CryptoDominanceCardProps> = ({
  snapshot,
  isLoading = false,
  onOpenChart,
}) => {
  const { locale, tx } = useLocale();
  const [showBasisInfo, setShowBasisInfo] = React.useState(false);

  const sourceLabel =
    snapshot?.source === "coinpaprika_top125"
      ? "CoinPaprika Top-125"
      : "CoinGecko Top-125";

  return (
    <div
      data-testid="crypto-dominance-card"
      className="mt-3 p-2.5 rounded-lg border border-border bg-surface text-xs space-y-2"
    >
      <div className="flex items-start justify-between gap-1.5">
        <p className="font-semibold text-accent text-xs leading-tight">
          {tx("هيمنة السوق العالمي", "Global Crypto Dominance")}
        </p>
        <button
          type="button"
          data-testid="dominance-basis-toggle"
          aria-expanded={showBasisInfo}
          onClick={() => setShowBasisInfo((v) => !v)}
          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded border border-border/80 bg-surface-2 text-[10px] font-medium text-muted hover:text-text hover:border-accent/50 transition-colors shrink-0"
          title={tx(
            "منهجية أفضل 125 عملة أصلية بدون المشتقات المغلفة (TradingView CRYPTOCAP)",
            "TradingView CRYPTOCAP Top-125 native coins (excl. wrapped/staked derivatives)"
          )}
        >
          <Info className="w-2.5 h-2.5 shrink-0" />
          <span>{tx("أفضل 125", "TV Top-125")}</span>
        </button>
      </div>

      {showBasisInfo && (
        <div
          data-testid="dominance-basis-info"
          className="rounded border border-border/70 bg-surface-2/70 px-2 py-1.5 text-[10px] text-muted leading-relaxed space-y-0.5"
        >
          <p className="text-text font-medium">
            {tx("أساس أفضل 125 عملة أصلية (CRYPTOCAP)", "TV Top-125 Basis (Ex-Wrapped)")}
          </p>
          <p>
            {tx(
              "تُحسب TOTAL من أكبر 125 عملة أصلية بعد استبعاد المشتقات المغلفة والمربوطة والرهن السائل (مثل stETH وWBTC وWETH وsUSDe وBUIDL). يعرض التغيير 24س النسبة المئوية النسبية تماماً مثل TradingView.",
              "TOTAL sums the Top 125 native coins excluding wrapped, liquid-staked, restaked & private-credit RWA tokens (e.g. stETH, WBTC, WETH, sUSDe, BUIDL). 24h % uses TradingView's relative dominance change."
            )}
          </p>
          {snapshot && (
            <p className="font-mono tabular-nums" dir="ltr">
              {sourceLabel} · n={snapshot.coinCount}
              {snapshot.excludedCount ? ` · excl=${snapshot.excludedCount}` : ""}
              {snapshot.stale ? " · stale" : ""}
            </p>
          )}
        </div>
      )}

      {isLoading && !snapshot ? (
        <div className="space-y-1.5 py-1">
          {Array.from({ length: 6 }).map((_, idx) => (
            <div key={idx} className="h-4 rounded mx-skeleton" />
          ))}
        </div>
      ) : !snapshot ? (
        <div className="py-2 text-center text-[11px] text-muted">
          {tx("بيانات الهيمنة غير متاحة حالياً —", "Dominance data unavailable —")}
        </div>
      ) : (
        <>
          <div className="space-y-1.5">
            {SIDEBAR_DOMINANCE_ORDER.map((ticker) => {
              const metric = snapshot.dominance[ticker];
              const pct = metric?.value ?? null;
              const relDelta = metric?.change24hRelPct ?? null;
              const deltaText = formatDominanceDelta(relDelta);
              const ppDeltaText = formatDominanceDelta(metric?.change24hPp ?? null);
              const barWidth =
                pct != null && Number.isFinite(pct)
                  ? Math.max(0, Math.min(100, pct))
                  : 0;
              const chartable =
                Boolean(onOpenChart) && CHARTABLE_DOMINANCE_SYMBOLS.has(ticker);
              const titleText = metric
                ? `${locale === "ar" ? metric.labelAr : metric.labelEn} (${ticker}): ${formatDominancePct(metric.value)}${deltaText ? ` (${deltaText} rel${ppDeltaText ? ` · ${ppDeltaText.replace("%", "")} pp` : ""})` : ""} · ${formatCompactUsd(metric.marketCapUsd)}${chartable ? (locale === "ar" ? " — اضغط لفتح الرسم" : " — Click to open chart") : ""}`
                : `${ticker}: —`;

              const rowContent = (
                <>
                  <div className="flex items-center justify-between gap-1 text-[11px] font-mono tabular-nums">
                    <span className="flex items-center gap-1.5 min-w-0 shrink-0">
                      <AssetIcon symbol={ticker} size={15} />
                      <span
                        dir="ltr"
                        className={`whitespace-nowrap shrink-0 font-medium ${
                          chartable
                            ? "text-muted group-hover:text-accent transition-colors"
                            : "text-muted"
                        }`}
                      >
                        {ticker}
                      </span>
                    </span>
                    <span className="flex items-center gap-1 shrink-0">
                      {deltaText && (
                        <span
                          dir="ltr"
                          className={`text-[10px] whitespace-nowrap ${
                            (relDelta ?? 0) > 0
                              ? "text-up"
                              : (relDelta ?? 0) < 0
                                ? "text-down"
                                : "text-muted"
                          }`}
                        >
                          {deltaText}
                        </span>
                      )}
                      <span dir="ltr" className="text-text font-semibold w-12 text-end">
                        {formatDominancePct(pct)}
                      </span>
                    </span>
                  </div>
                  <div className="h-1 w-full rounded-full bg-surface-2 overflow-hidden mt-0.5">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${barWidth.toFixed(1)}%`,
                        backgroundColor: metric?.color ?? "#64748b",
                      }}
                    />
                  </div>
                </>
              );

              if (chartable) {
                return (
                  <button
                    key={ticker}
                    type="button"
                    data-testid={`dom-row-${ticker}`}
                    onClick={() => onOpenChart?.(ticker)}
                    title={titleText}
                    className="group block w-full text-start rounded px-1 py-0.5 -mx-1 hover:bg-surface-2/80 transition-colors cursor-pointer"
                  >
                    {rowContent}
                  </button>
                );
              }

              return (
                <div
                  key={ticker}
                  data-testid={`dom-row-${ticker}`}
                  title={titleText}
                  className="px-1 py-0.5 -mx-1"
                >
                  {rowContent}
                </div>
              );
            })}
          </div>

          <div className="pt-2 mt-1 border-t border-border/70 grid grid-cols-2 gap-1.5">
            {SIDEBAR_CAP_ORDER.map((capTicker) => {
              const cap = snapshot.caps[capTicker];
              const chartable =
                Boolean(onOpenChart) && CHARTABLE_DOMINANCE_SYMBOLS.has(capTicker);
              const chg = cap.change24hPct;
              const inner = (
                <div dir="ltr" className="space-y-0.5">
                  <div className="flex items-center justify-between gap-1 text-[10px]">
                    <span className="inline-flex items-center gap-1 font-mono font-semibold text-muted group-hover:text-accent transition-colors shrink-0 whitespace-nowrap">
                      <AssetIcon symbol={capTicker} size={12} />
                      <span dir="ltr" className="whitespace-nowrap shrink-0">
                        {capTicker}
                      </span>
                    </span>
                    {chg != null && (
                      <span
                        dir="ltr"
                        className={`font-mono tabular-nums text-[9px] font-medium px-1 py-px rounded shrink-0 whitespace-nowrap ${
                          chg >= 0 ? "bg-up/12 text-up" : "bg-down/12 text-down"
                        }`}
                      >
                        {chg >= 0 ? "+" : ""}
                        {chg.toFixed(1)}%
                      </span>
                    )}
                  </div>
                  <div
                    dir="ltr"
                    className="font-mono tabular-nums text-[11px] font-semibold text-text text-start"
                  >
                    {formatCompactUsd(cap.valueUsd)}
                  </div>
                </div>
              );

              if (chartable) {
                return (
                  <button
                    key={capTicker}
                    type="button"
                    data-testid={`dom-cap-${capTicker}`}
                    onClick={() => onOpenChart?.(capTicker)}
                    title={`${locale === "ar" ? cap.labelAr : cap.labelEn} — ${tx("اضغط لفتح الرسم", "Click to open chart")}`}
                    className="group rounded border border-border/60 bg-surface-2/50 hover:border-accent/50 px-1.5 py-1 text-start transition-colors cursor-pointer"
                  >
                    {inner}
                  </button>
                );
              }

              return (
                <div
                  key={capTicker}
                  data-testid={`dom-cap-${capTicker}`}
                  className="rounded border border-border/60 bg-surface-2/50 px-1.5 py-1 text-start"
                >
                  {inner}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
};
