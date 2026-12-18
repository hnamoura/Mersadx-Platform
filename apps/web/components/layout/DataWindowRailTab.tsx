"use client";

import * as React from "react";
import { Download } from "lucide-react";
import { formatAssetPrice } from "@mersadx/shared";
import { useLocale } from "@/lib/locale";
import type { ChartControllerActions, ChartSnapshot, HoveredCandleSnapshot } from "@/lib/store";

interface DataWindowRailTabProps {
  activeSymbol: string;
  hoveredCandle: HoveredCandleSnapshot | null;
  chartActionsRef: React.MutableRefObject<ChartControllerActions | null>;
}

export const DataWindowRailTab: React.FC<DataWindowRailTabProps> = ({
  activeSymbol,
  hoveredCandle,
  chartActionsRef,
}) => {
  const { tx } = useLocale();
  const [snapshot, setSnapshot] = React.useState<ChartSnapshot | null>(null);

  React.useEffect(() => {
    const pull = () => setSnapshot(chartActionsRef.current?.getSnapshot?.() ?? null);
    pull();
    const id = setInterval(pull, 2000);
    return () => clearInterval(id);
  }, [activeSymbol, chartActionsRef]);

  return (
    <div className="flex-1 flex flex-col overflow-hidden text-xs">
      <div className="flex items-center justify-between mb-2 px-1">
        <span className="font-semibold text-muted">
          {snapshot ? `${snapshot.symbol} (${snapshot.timeframe})` : tx("بيانات الشموع", "Candle Data")}
        </span>
        <button
          type="button"
          disabled={!snapshot || snapshot.bars.length === 0}
          onClick={() => {
            if (!snapshot) return;
            const indKeysPerInd = snapshot.indicators.map((ind) => Object.keys(ind.latest));
            const indHeaders = snapshot.indicators.flatMap((ind, i) =>
              indKeysPerInd[i].map((k) => `${ind.name}_${k}`)
            );
            const rows = [
              ["time", "open", "high", "low", "close", "volume", ...indHeaders].join(","),
              ...snapshot.bars.map((b, idx) => {
                const rowVals = snapshot.indicators.flatMap((ind, i) => {
                  const rowObj = ind.history?.[idx] ?? (idx === snapshot.bars.length - 1 ? ind.latest : {});
                  return indKeysPerInd[i].map((k) =>
                    rowObj[k] !== undefined ? String(rowObj[k]) : ""
                  );
                });
                return [
                  new Date(b.time).toISOString(),
                  b.open,
                  b.high,
                  b.low,
                  b.close,
                  b.volume,
                  ...rowVals,
                ].join(",");
              }),
            ];
            const blob = new Blob([rows.join("\n")], { type: "text/csv;charset=utf-8;" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = `mersadx-${snapshot.symbol}-${snapshot.timeframe}.csv`;
            a.click();
            URL.revokeObjectURL(url);
          }}
          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-border bg-surface-2 text-xs text-accent hover:border-accent disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5" />
          <span>CSV</span>
        </button>
      </div>
      {!snapshot || snapshot.bars.length === 0 ? (
        <div className="py-8 text-center text-muted">
          {tx("يتم تحميل بيانات الشموع…", "Loading candle data…")}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto space-y-2">
          {(() => {
            const latestBar = snapshot.bars[snapshot.bars.length - 1];
            const bar = hoveredCandle
              ? hoveredCandle
              : latestBar
                ? {
                    timestamp: latestBar.time,
                    open: latestBar.open,
                    high: latestBar.high,
                    low: latestBar.low,
                    close: latestBar.close,
                    volume: latestBar.volume,
                    changePct:
                      latestBar.open > 0
                        ? ((latestBar.close - latestBar.open) / latestBar.open) * 100
                        : 0,
                  }
                : null;
            if (!bar) return null;
            const rng = bar.high - bar.low;
            return (
              <div className="p-2 rounded border border-accent/30 bg-surface-2 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-accent">
                    {hoveredCandle
                      ? tx("الشمعة عند المؤشر", "Cursor Bar")
                      : tx("آخر شمعة", "Latest Bar")}
                  </span>
                  <span dir="ltr" className="font-mono text-muted">
                    {new Date(bar.timestamp).toLocaleTimeString([], {
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-x-3 gap-y-1 font-mono text-xs" dir="ltr">
                  <div className="flex justify-between">
                    <span className="text-muted">O</span>
                    <span className="text-text">{formatAssetPrice(bar.open, snapshot.symbol)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">H</span>
                    <span className="text-up">{formatAssetPrice(bar.high, snapshot.symbol)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">L</span>
                    <span className="text-down">{formatAssetPrice(bar.low, snapshot.symbol)}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">C</span>
                    <span className={bar.close >= bar.open ? "text-up" : "text-down"}>
                      {formatAssetPrice(bar.close, snapshot.symbol)}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Chg</span>
                    <span className={bar.changePct >= 0 ? "text-up" : "text-down"}>
                      {bar.changePct >= 0 ? "+" : ""}
                      {bar.changePct.toFixed(2)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-muted">Rng</span>
                    <span className="text-text">{formatAssetPrice(rng, snapshot.symbol)}</span>
                  </div>
                  <div className="col-span-2 flex justify-between border-t border-border/40 pt-1">
                    <span className="text-muted">Vol</span>
                    <span className="text-text">{Math.round(bar.volume).toLocaleString()}</span>
                  </div>
                </div>
              </div>
            );
          })()}
          {snapshot.indicators.length > 0 && (
            <div className="p-2 rounded border border-border bg-surface-2 space-y-1">
              <div className="text-xs font-semibold text-muted">
                {tx("المؤشرات الحالية", "Active Indicators")}
              </div>
              {snapshot.indicators.map((ind) => (
                <div key={ind.id} className="flex items-center justify-between gap-2 font-mono text-xs">
                  <span className="text-accent font-semibold">{ind.name}</span>
                  <span className="text-text truncate">
                    {Object.entries(ind.latest)
                      .map(([k, v]) => `${k}:${v?.toFixed(2)}`)
                      .join(" ") || "--"}
                  </span>
                </div>
              ))}
            </div>
          )}
          <div className="border border-border rounded overflow-auto max-h-72">
            <table className="w-full text-xs font-mono">
              <thead className="sticky top-0 z-10 bg-surface-2 text-muted border-b border-border">
                <tr>
                  <th className="p-1 text-start">{tx("وقت", "Time")}</th>
                  <th className="p-1 text-end">O</th>
                  <th className="p-1 text-end">C</th>
                  <th className="p-1 text-end">V</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50">
                {snapshot.bars
                  .slice(-30)
                  .reverse()
                  .map((b) => (
                    <tr key={b.time}>
                      <td dir="ltr" className="p-1 text-muted">
                        {new Date(b.time).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </td>
                      <td dir="ltr" className="p-1 text-end">{formatAssetPrice(b.open, snapshot.symbol)}</td>
                      <td
                        dir="ltr"
                        className={`p-1 text-end ${
                          b.close >= b.open ? "text-up" : "text-down"
                        }`}
                      >
                        {formatAssetPrice(b.close, snapshot.symbol)}
                      </td>
                      <td dir="ltr" className="p-1 text-end text-muted">{Math.round(b.volume)}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
