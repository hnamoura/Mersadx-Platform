"use client";

import * as React from "react";
import { TrendingUp, MapPin, BarChart2, X } from "lucide-react";
import { useChartStore } from "@/lib/store";
import { useLocale } from "@/lib/locale";

export const StrategyEquityDock: React.FC = () => {
  const { tx } = useLocale();
  const {
    customScripts,
    strategyMarkersVisible,
    setStrategyMarkersVisible,
    strategyEquityDocked,
    setStrategyEquityDocked,
    setPaperTerminalOpen,
    setPaperTerminalTab,
  } = useChartStore();

  const strategyScripts = React.useMemo(
    () => customScripts.filter((s) => s.visible && Boolean(s.result?.strategy)),
    [customScripts]
  );

  const [selectedId, setSelectedId] = React.useState<string>("");

  React.useEffect(() => {
    if (strategyScripts.length === 0) return;
    if (!strategyScripts.some((s) => s.id === selectedId)) {
      setSelectedId(strategyScripts[0].id);
    }
  }, [strategyScripts, selectedId]);

  const activeScript =
    strategyScripts.find((s) => s.id === selectedId) ?? strategyScripts[0] ?? null;
  const strategy = activeScript?.result?.strategy;

  if (!activeScript || !strategy) return null;

  const curve = strategy.equityCurve.length > 0 ? strategy.equityCurve : [10000];
  const startEq = curve[0] ?? 10000;
  const endEq = curve[curve.length - 1] ?? startEq;
  const bhEndEq = startEq * (1 + (strategy.buyHoldReturnPct ?? 0) / 100);
  const alphaPct = Number((strategy.netProfitPct - (strategy.buyHoldReturnPct ?? 0)).toFixed(2));
  const minEq = Math.min(...curve, startEq, bhEndEq);
  const maxEq = Math.max(...curve, startEq, bhEndEq);
  const span = Math.max(1e-6, maxEq - minEq);
  const width = 640;
  const height = 84;
  const padY = 6;

  const coords = curve.map((val, i) => {
    const x = curve.length > 1 ? (i / (curve.length - 1)) * width : width / 2;
    const y = padY + (1 - (val - minEq) / span) * (height - padY * 2);
    return { x, y };
  });
  const polylinePts = coords.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const areaPts =
    coords.length > 1
      ? `0,${height} ${polylinePts} ${width},${height}`
      : `0,${height} ${width},${height}`;
  const baseY = padY + (1 - (startEq - minEq) / span) * (height - padY * 2);
  const bhEndY = padY + (1 - (bhEndEq - minEq) / span) * (height - padY * 2);
  const isUp = strategy.netProfit >= 0;
  const strokeColor = isUp ? "#22c55e" : "#ef4444";

  return (
    <div
      data-testid="chart-strategy-bar"
      className="relative shrink-0 z-20 border-t border-border glass-bar px-2.5 py-1.5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-accent/15 text-accent font-mono font-semibold">
            <TrendingUp className="w-3 h-3" />
            {tx("الاستراتيجية", "Strategy")}
          </span>
          {strategyScripts.length > 1 ? (
            <select
              aria-label={tx("اختر الاستراتيجية", "Select active strategy")}
              value={activeScript.id}
              onChange={(e) => setSelectedId(e.target.value)}
              className="px-2 py-0.5 rounded glass-input text-xs font-medium text-text outline-none focus:border-accent"
            >
              {strategyScripts.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.title}
                </option>
              ))}
            </select>
          ) : (
            <span className="font-semibold text-text truncate max-w-[180px]">
              {activeScript.title}
            </span>
          )}
          <div className="hidden sm:flex items-center gap-2 font-mono text-[11px] text-muted tabular-nums">
            <span dir="ltr" className={isUp ? "text-up font-bold" : "text-down font-bold"}>
              {strategy.netProfitPct >= 0 ? "+" : ""}
              {strategy.netProfitPct.toFixed(2)}%
            </span>
            <span>·</span>
            <span>
              {tx("صفقات:", "Trades:")} <strong className="text-text">{strategy.totalTrades}</strong>
            </span>
            <span>·</span>
            <span
              data-testid="strategy-dock-ls-pill"
              dir="ltr"
              className="px-1.5 py-0.5 rounded glass-chip text-[10px]"
            >
              L:{strategy.longTrades} ({strategy.longWinRate.toFixed(0)}%) / S:{strategy.shortTrades} ({strategy.shortWinRate.toFixed(0)}%)
            </span>
            <span>·</span>
            <span
              data-testid="strategy-dock-alpha-badge"
              dir="ltr"
              className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold ${
                alphaPct >= 0
                  ? "border-up/40 bg-up/10 text-up"
                  : "border-down/40 bg-down/10 text-down"
              }`}
            >
              vs B&H: {alphaPct >= 0 ? "+" : ""}
              {alphaPct.toFixed(1)}%
            </span>
            <span>·</span>
            <span>
              {tx("تراجع:", "DD:")}{" "}
              <strong dir="ltr" className="text-down">-{strategy.maxDrawdownPct.toFixed(2)}%</strong>
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="toggle-strategy-markers"
            aria-pressed={strategyMarkersVisible}
            onClick={() => setStrategyMarkersVisible(!strategyMarkersVisible)}
            className={`px-2 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
              strategyMarkersVisible
                ? "glass-chip-active"
                : "glass-chip text-muted hover:text-text"
            }`}
          >
            <MapPin className="w-3 h-3" />
            <span>{tx("علامات الصفقات", "Trade Markers")}</span>
          </button>
          <button
            type="button"
            data-testid="toggle-strategy-equity"
            aria-pressed={strategyEquityDocked}
            onClick={() => setStrategyEquityDocked(!strategyEquityDocked)}
            className={`px-2 py-1 rounded text-[11px] font-medium inline-flex items-center gap-1 transition-colors ${
              strategyEquityDocked
                ? "glass-chip-active"
                : "glass-chip text-muted hover:text-text"
            }`}
          >
            <TrendingUp className="w-3 h-3" />
            <span>{tx("منحنى رأس المال", "Equity Curve")}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setPaperTerminalTab("strategy");
              setPaperTerminalOpen(true);
            }}
            className="px-2 py-1 rounded glass-chip text-[11px] text-muted hover:text-text inline-flex items-center gap-1"
            title={tx("فتح مختبر الاستراتيجيات", "Open full Strategy Tester")}
          >
            <BarChart2 className="w-3 h-3" />
            <span className="hidden md:inline">{tx("المختبر", "Tester")}</span>
          </button>
        </div>
      </div>

      {strategyEquityDocked && curve.length > 1 && (
        <div
          data-testid="chart-strategy-equity-dock"
          className="mt-2 rounded-lg glass-surface border border-border p-2"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-muted mb-1 tabular-nums">
            <div className="flex flex-wrap items-center gap-3">
              <span>
                {tx("رأس المال:", "Equity:")}{" "}
                <strong dir="ltr" className="text-text">{endEq.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
              </span>
              <span>
                {tx("البداية:", "Start:")}{" "}
                <strong dir="ltr" className="text-text">{startEq.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
              </span>
              <span>
                {tx("القمة:", "Peak:")}{" "}
                <strong dir="ltr" className="text-up">{maxEq.toLocaleString(undefined, { maximumFractionDigits: 2 })}</strong>
              </span>
              <span>
                {tx("صافي الربح:", "Net:")}{" "}
                <strong dir="ltr" className={isUp ? "text-up" : "text-down"}>
                  {strategy.netProfit >= 0 ? "+" : ""}
                  {strategy.netProfit.toFixed(2)} ({strategy.netProfitPct >= 0 ? "+" : ""}
                  {strategy.netProfitPct.toFixed(2)}%)
                </strong>
              </span>
              <span dir="ltr" className="text-amber-400">
                B&H: {(strategy.buyHoldReturnPct ?? 0) >= 0 ? "+" : ""}
                {(strategy.buyHoldReturnPct ?? 0).toFixed(2)}%
              </span>
            </div>
            <button
              type="button"
              onClick={() => setStrategyEquityDocked(false)}
              className="p-0.5 text-muted hover:text-text"
              aria-label={tx("إخفاء منحنى رأس المال", "Close equity curve")}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div dir="ltr">
            <svg
              viewBox={`0 0 ${width} ${height}`}
              preserveAspectRatio="none"
              className="w-full h-20 block overflow-visible"
              role="img"
              aria-label={tx("منحنى رأس مال الاستراتيجية", "Strategy equity curve")}
            >
              <defs>
                <linearGradient id={`eq-grad-${activeScript.id}`} x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0%" stopColor={strokeColor} stopOpacity="0.28" />
                  <stop offset="100%" stopColor={strokeColor} stopOpacity="0.02" />
                </linearGradient>
              </defs>
              <line
                x1={0}
                y1={baseY}
                x2={width}
                y2={baseY}
                stroke="#64748b"
                strokeDasharray="3 3"
                strokeWidth="1"
              />
              <line
                data-testid="strategy-dock-bh-line"
                x1={0}
                y1={baseY}
                x2={width}
                y2={bhEndY}
                stroke="#f59e0b"
                strokeDasharray="5 4"
                strokeWidth="1.4"
                strokeOpacity="0.85"
              />
              <polygon points={areaPts} fill={`url(#eq-grad-${activeScript.id})`} />
              <polyline
                fill="none"
                stroke={strokeColor}
                strokeWidth="2"
                strokeLinejoin="round"
                strokeLinecap="round"
                points={polylinePts}
              />
            </svg>
          </div>
        </div>
      )}
    </div>
  );
};
