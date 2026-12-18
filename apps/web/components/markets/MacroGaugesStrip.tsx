"use client";

import * as React from "react";
import { fetchMarketMacro, type MacroGaugesPayload } from "@/lib/market-data";
import { formatCompactUsd } from "@mersadx/shared";

interface MacroGaugesStripProps {
  compact?: boolean;
  className?: string;
}

export const MacroGaugesStrip: React.FC<MacroGaugesStripProps> = ({
  compact = false,
  className = "",
}) => {
  const [data, setData] = React.useState<MacroGaugesPayload | null>(null);

  React.useEffect(() => {
    let active = true;
    const load = () => {
      void fetchMarketMacro().then((res) => {
        if (active && res) setData(res);
      });
    };
    load();
    const id = setInterval(load, 60_000);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, []);

  if (!data?.gauges) return null;

  const { DXY, "BTC.D": btcD, TOTAL } = data.gauges;
  if (!DXY && !btcD && !TOTAL) return null;

  const chipCls = compact
    ? "inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-surface-2/80 border border-border/50 text-[10px] font-mono whitespace-nowrap"
    : "inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-surface-2 border border-border text-xs font-mono whitespace-nowrap";

  return (
    <div
      data-testid="macro-gauges-strip"
      className={`flex flex-wrap items-center gap-1.5 ${className}`}
    >
      {DXY && (
        <span className={chipCls} title="US Dollar Index (DXY)">
          <span className="text-muted">DXY</span>
          <strong dir="ltr" className="text-text">
            {DXY.value.toFixed(2)}
          </strong>
          {DXY.changePct != null && (
            <span
              dir="ltr"
              className={DXY.changePct >= 0 ? "text-up" : "text-down"}
            >
              {DXY.changePct >= 0 ? "+" : ""}
              {DXY.changePct.toFixed(2)}%
            </span>
          )}
        </span>
      )}
      {btcD && (
        <span className={chipCls} title="Bitcoin Dominance (BTC.D)">
          <span className="text-muted">BTC.D</span>
          <strong dir="ltr" className="text-text">
            {btcD.value.toFixed(1)}%
          </strong>
        </span>
      )}
      {TOTAL && (
        <span className={chipCls} title="Total Crypto Market Cap (TOTAL)">
          <span className="text-muted">TOTAL</span>
          <strong dir="ltr" className="text-text">
            {formatCompactUsd(TOTAL.value)}
          </strong>
          {TOTAL.changePct != null && (
            <span
              dir="ltr"
              className={TOTAL.changePct >= 0 ? "text-up" : "text-down"}
            >
              {TOTAL.changePct >= 0 ? "+" : ""}
              {TOTAL.changePct.toFixed(2)}%
            </span>
          )}
        </span>
      )}
    </div>
  );
};
