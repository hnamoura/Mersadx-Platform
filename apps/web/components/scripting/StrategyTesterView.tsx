"use client";

import * as React from "react";
import type { StrategyReport, StrategyTrade, Candle } from "@/lib/scripting/mersadscript/evaluator";
import type { ScriptInputDef } from "@/lib/store";
import { scriptEngine, type ScriptLanguage } from "@/lib/scripting/engine";
import { runMonteCarlo, type PaperOrder } from "@/lib/paper-trading";
import { useLocale } from "@/lib/locale";
import { Download, Sliders, Activity, ListChecks, TrendingUp, Bell, Forward } from "lucide-react";

interface StrategyTesterViewProps {
  strategy: StrategyReport;
  scriptTitle?: string;
  symbol?: string;
  candles?: Candle[];
  source?: string;
  language?: ScriptLanguage;
  inputs?: Record<string, number | string | boolean>;
  inputDefs?: ScriptInputDef[];
  autoForwardPaper?: boolean;
  onToggleAutoForward?: () => void;
  onCreateAlertFromScript?: () => void;
  onJumpToTime?: (timestampMs: number) => void;
  onApplyOptimizedInputs?: (patch: Record<string, number>) => void;
  compact?: boolean;
}

type TesterTab = "overview" | "equity" | "trades" | "mc" | "optimize";

export const StrategyTesterView: React.FC<StrategyTesterViewProps> = ({
  strategy,
  scriptTitle = "Strategy",
  symbol = "BTCUSDT",
  candles = [],
  source = "",
  language = "mersadscript",
  inputs = {},
  inputDefs = [],
  autoForwardPaper = false,
  onToggleAutoForward,
  onCreateAlertFromScript,
  onJumpToTime,
  onApplyOptimizedInputs,
  compact = false,
}) => {
  const { tx } = useLocale();
  const [tab, setTab] = React.useState<TesterTab>("overview");
  const [page, setPage] = React.useState(0);
  const numericDefs = React.useMemo(
    () => inputDefs.filter((d) => d.kind !== "bool" && d.kind !== "color" && d.kind !== "point" && typeof d.default === "number"),
    [inputDefs]
  );
  const [optKeyA, setOptKeyA] = React.useState<string>("");
  const [optKeyB, setOptKeyB] = React.useState<string>("");
  const [optRunning, setOptRunning] = React.useState(false);
  const [optGrid, setOptGrid] = React.useState<Array<{ a: number; b: number; netPct: number; pf: number; dd: number }>>([]);

  React.useEffect(() => {
    if (numericDefs.length >= 1 && !optKeyA) setOptKeyA(numericDefs[0].key);
    if (numericDefs.length >= 2 && !optKeyB) setOptKeyB(numericDefs[1].key);
  }, [numericDefs, optKeyA, optKeyB]);

  const drawdownCurve = React.useMemo(() => {
    let peak = strategy.equityCurve[0] ?? 10000;
    return strategy.equityCurve.map((eq) => {
      if (eq > peak) peak = eq;
      return peak > 0 ? Number((((peak - eq) / peak) * 100).toFixed(2)) : 0;
    });
  }, [strategy.equityCurve]);

  const mc = React.useMemo(() => {
    const pseudoOrders: PaperOrder[] = strategy.trades.map((tr, i) => ({
      id: `bt-${i}`,
      symbol,
      side: tr.side,
      orderType: "market",
      qty: 1,
      entryPrice: tr.entryPrice,
      exitPrice: tr.exitPrice,
      status: "closed",
      createdAt: tr.entryTime,
      closedAt: tr.exitTime,
      realizedPnl: tr.pnl,
    }));
    return runMonteCarlo(pseudoOrders, Math.max(100, strategy.equityCurve[0] ?? 10000), 0.02, 500);
  }, [strategy.trades, strategy.equityCurve, symbol]);

  const runOptimizer = async () => {
    if (!source || candles.length < 30 || !optKeyA || optRunning) return;
    setOptRunning(true);
    setOptGrid([]);
    const defA = numericDefs.find((d) => d.key === optKeyA);
    const defB = numericDefs.find((d) => d.key === optKeyB);
    const baseA = Number(inputs[optKeyA] ?? defA?.default ?? 10);
    const baseB = defB ? Number(inputs[optKeyB] ?? defB.default ?? 20) : 0;
    const mkVals = (base: number, minV?: number, maxV?: number) => {
      const candidates = [0.65, 0.85, 1, 1.3].map((m) => {
        const raw = base >= 4 ? Math.round(base * m) : Number((base * m).toFixed(2));
        const clampedMin = typeof minV === "number" ? Math.max(minV, raw) : Math.max(1, raw);
        return typeof maxV === "number" ? Math.min(maxV, clampedMin) : clampedMin;
      });
      return Array.from(new Set(candidates)).slice(0, 4);
    };
    const valsA = mkVals(baseA, defA?.min, defA?.max);
    const valsB = defB && optKeyB !== optKeyA ? mkVals(baseB, defB.min, defB.max) : [baseB];
    const results: Array<{ a: number; b: number; netPct: number; pf: number; dd: number }> = [];
    for (const aVal of valsA) {
      for (const bVal of valsB) {
        const nextInputs = {
          ...inputs,
          [optKeyA]: aVal,
          ...(defB && optKeyB !== optKeyA ? { [optKeyB]: bVal } : {}),
        };
        const res = await scriptEngine.run(language, source, { candles: candles.slice(-500), inputs: nextInputs, symbol });
        if (res.ok && res.result?.strategy) {
          results.push({
            a: aVal,
            b: bVal,
            netPct: res.result.strategy.netProfitPct,
            pf: res.result.strategy.profitFactor,
            dd: res.result.strategy.maxDrawdownPct,
          });
        }
      }
    }
    setOptGrid(results);
    setOptRunning(false);
  };

  const downloadTrades = (fmt: "csv" | "json") => {
    const text =
      fmt === "json"
        ? JSON.stringify(strategy, null, 2)
        : [
            "side,entryTime,entryPrice,exitTime,exitPrice,pnl,pnlPct,barsHeld,reason",
            ...strategy.trades.map((tr: StrategyTrade) =>
              [
                tr.side,
                new Date(tr.entryTime).toISOString(),
                tr.entryPrice,
                new Date(tr.exitTime).toISOString(),
                tr.exitPrice,
                tr.pnl,
                tr.pnlPct,
                tr.barsHeld ?? 0,
                tr.reason ?? "",
              ].join(",")
            ),
          ].join("\n");
    const blob = new Blob([text], { type: fmt === "json" ? "application/json" : "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `mersadx-backtest-${scriptTitle.replace(/\s+/g, "-").toLowerCase()}.${fmt}`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const reversedTrades = React.useMemo(() => [...strategy.trades].reverse(), [strategy.trades]);
  const perPage = compact ? 8 : 12;
  const totalPages = Math.max(1, Math.ceil(reversedTrades.length / perPage));
  const visibleTrades = reversedTrades.slice(page * perPage, (page + 1) * perPage);

  return (
    <div className="space-y-2.5 text-xs">
      {/* Action Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              { id: "overview", ar: "نظرة عامة", en: "Overview", icon: Activity },
              { id: "equity", ar: "منحنى العائد", en: "Equity + DD", icon: TrendingUp },
              { id: "trades", ar: `الصفقات (${strategy.totalTrades})`, en: `Trades (${strategy.totalTrades})`, icon: ListChecks },
              { id: "mc", ar: "مونت كارلو", en: "Monte Carlo", icon: Activity },
              ...(numericDefs.length >= 1 && source && candles.length >= 30
                ? [{ id: "optimize" as const, ar: "محسّن 2D", en: "Optimizer", icon: Sliders }]
                : []),
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`px-2 py-1 rounded border text-xs flex items-center gap-1 transition-colors ${
                  tab === t.id
                    ? "border-accent bg-accent/15 text-accent font-semibold"
                    : "border-border bg-surface text-muted hover:text-text"
                }`}
              >
                <Icon className="w-3 h-3" />
                <span>{tx(t.ar, t.en)}</span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-1.5">
          {onToggleAutoForward && (
            <button
              type="button"
              onClick={onToggleAutoForward}
              className={`px-2 py-1 rounded border text-xs flex items-center gap-1 ${
                autoForwardPaper
                  ? "border-up bg-up/15 text-up font-medium"
                  : "border-border bg-surface text-muted hover:text-text"
              }`}
              title={tx("تحويل إشارات الاستراتيجية إلى المحفظة التجريبية تلقائياً", "Auto-forward new signals to Paper Trading")}
            >
              <Forward className="w-3 h-3" />
              <span>{tx("تمرير للتجريبي", "Forward Paper")}</span>
            </button>
          )}
          {onCreateAlertFromScript && (
            <button
              type="button"
              onClick={onCreateAlertFromScript}
              className="px-2 py-1 rounded border border-border bg-surface text-xs text-muted hover:text-accent flex items-center gap-1"
              title={tx("إنشاء تنبيه سحابي من السكربت", "Create Alert from Script")}
            >
              <Bell className="w-3 h-3" />
              <span>{tx("تنبيه", "Alert")}</span>
            </button>
          )}
        </div>
      </div>

      {tab === "overview" && (
        <div className="space-y-2.5">
          <div className={`grid ${compact ? "grid-cols-3 sm:grid-cols-6" : "grid-cols-2"} gap-1.5 font-mono text-xs`}>
            <div className="p-1.5 rounded bg-surface border border-border">
              <div className="text-muted font-sans">{tx("صافي الربح", "Net Profit")}</div>
              <div className={strategy.netProfitPct >= 0 ? "text-up font-bold" : "text-down font-bold"}>
                {strategy.netProfitPct >= 0 ? "+" : ""}{strategy.netProfitPct}% (${strategy.netProfit})
              </div>
            </div>
            <div className="p-1.5 rounded bg-surface border border-border">
              <div className="text-muted font-sans">{tx("نسبة النجاح / الصفقات", "Win Rate / Trades")}</div>
              <div>{strategy.winRate.toFixed(1)}% · {strategy.totalTrades}</div>
            </div>
            <div className="p-1.5 rounded bg-surface border border-border">
              <div className="text-muted font-sans">{tx("معامل الربح", "Profit Factor")}</div>
              <div>{strategy.profitFactor.toFixed(2)}</div>
            </div>
            <div className="p-1.5 rounded bg-surface border border-border">
              <div className="text-muted font-sans">{tx("أقصى تراجع", "Max Drawdown")}</div>
              <div className="text-down">{strategy.maxDrawdownPct.toFixed(2)}%</div>
            </div>
            <div className="p-1.5 rounded bg-surface border border-border">
              <div className="text-muted font-sans">{tx("شارب / سورتينو", "Sharpe / Sortino")}</div>
              <div>{strategy.sharpeRatio.toFixed(2)} / {strategy.sortinoRatio.toFixed(2)}</div>
            </div>
            <div className="p-1.5 rounded bg-surface border border-border">
              <div className="text-muted font-sans">{tx("كالمار / احتفاظ", "Calmar / Avg Bars")}</div>
              <div>{strategy.calmarRatio.toFixed(2)} · {strategy.avgBarsInTrade.toFixed(1)}b</div>
            </div>
            <div className="p-1.5 rounded bg-surface border border-border">
              <div className="text-muted font-sans">{tx("تتابع فوز / خسارة", "Consec W / L")}</div>
              <div>
                <span className="text-up">{strategy.maxConsecutiveWins}W</span> /{" "}
                <span className="text-down">{strategy.maxConsecutiveLosses}L</span>
              </div>
            </div>
            <div className="p-1.5 rounded bg-surface border border-border">
              <div className="text-muted font-sans">{tx("شراء/بيع + احتفاظ بالسوق", "B&H vs L/S")}</div>
              <div>B&H {strategy.buyHoldReturnPct >= 0 ? "+" : ""}{strategy.buyHoldReturnPct.toFixed(1)}%</div>
            </div>
          </div>

          {strategy.monthlyReturns.length > 0 && (
            <div className="p-2 rounded bg-surface border border-border space-y-1">
              <div className="font-semibold text-xs text-muted">{tx("العائد الشهري", "Monthly Returns")}</div>
              <div className="flex flex-wrap gap-1 font-mono text-xs">
                {strategy.monthlyReturns.slice(-12).map((m) => (
                  <span
                    key={m.month}
                    className={`px-1.5 py-0.5 rounded border ${
                      m.pnl >= 0 ? "border-up/40 bg-up/10 text-up" : "border-down/40 bg-down/10 text-down"
                    }`}
                  >
                    {m.month}: {m.pnlPct >= 0 ? "+" : ""}{m.pnlPct.toFixed(1)}%
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "equity" && strategy.equityCurve.length > 1 && (
        <div className="space-y-2">
          <div className="p-2 rounded bg-surface border border-border">
            <div className="flex items-center justify-between text-xs text-muted mb-1">
              <span>{tx("منحنى حقوق الملكية مقابل الشراء والاحتفاظ", "Equity Curve vs Buy & Hold")}</span>
              <span className="font-mono text-text">
                B&H: {strategy.buyHoldReturnPct >= 0 ? "+" : ""}{strategy.buyHoldReturnPct.toFixed(2)}%
              </span>
            </div>
            <svg viewBox="0 0 280 72" className="w-full h-20">
              {(() => {
                const pts = strategy.equityCurve;
                const eq0 = pts[0] || 10000;
                const bhEnd = eq0 * (1 + strategy.buyHoldReturnPct / 100);
                const mn = Math.min(...pts, eq0, bhEnd);
                const mx = Math.max(...pts, eq0, bhEnd, mn + 1);
                const sp = mx - mn;
                const stratPts = pts
                  .map((v, idx) => `${((idx / (pts.length - 1)) * 272 + 4).toFixed(1)},${(66 - ((v - mn) / sp) * 60).toFixed(1)}`)
                  .join(" ");
                const yBh0 = (66 - ((eq0 - mn) / sp) * 60).toFixed(1);
                const yBh1 = (66 - ((bhEnd - mn) / sp) * 60).toFixed(1);
                return (
                  <>
                    <line x1="4" y1={yBh0} x2="276" y2={yBh1} stroke="#f59e0b" strokeWidth="1.2" strokeDasharray="4 3" />
                    <polyline fill="none" stroke="#22c55e" strokeWidth="1.8" points={stratPts} />
                  </>
                );
              })()}
            </svg>
          </div>
          <div className="p-2 rounded bg-surface border border-border">
            <div className="text-xs text-muted mb-1">{tx("تراجع القمة (Underwater DD%)", "Underwater Drawdown %")}</div>
            <svg viewBox="0 0 280 48" className="w-full h-12">
              {(() => {
                const maxDd = Math.max(...drawdownCurve, 1);
                const pts = drawdownCurve
                  .map((dd, idx) => `${((idx / Math.max(1, drawdownCurve.length - 1)) * 272 + 4).toFixed(1)},${(4 + (dd / maxDd) * 40).toFixed(1)}`)
                  .join(" ");
                return <polyline fill="none" stroke="#ef4444" strokeWidth="1.5" points={pts} />;
              })()}
            </svg>
          </div>
        </div>
      )}

      {tab === "trades" && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-muted">
            <span>{tx("سجل صفقات الباك-تست (انقر للانتقال للشمعة)", "Backtest Trades (click row to jump)")}</span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => downloadTrades("csv")}
                className="px-1.5 py-0.5 rounded border border-border bg-surface text-text flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> CSV
              </button>
              <button
                type="button"
                onClick={() => downloadTrades("json")}
                className="px-1.5 py-0.5 rounded border border-border bg-surface text-text"
              >
                JSON
              </button>
            </div>
          </div>
          <div dir="ltr" className="max-h-40 overflow-y-auto divide-y divide-border/50 text-xs font-mono">
            {visibleTrades.map((tr, idx) => (
              <button
                key={idx}
                type="button"
                onClick={() => onJumpToTime?.(tr.entryTime)}
                className="w-full py-1 px-1 flex items-center justify-between hover:bg-surface-2 rounded text-start"
              >
                <span className={tr.side === "buy" ? "text-up" : "text-down"}>
                  {tr.side.toUpperCase()} {Number(tr.entryPrice).toFixed(2)} → {Number(tr.exitPrice).toFixed(2)}
                  {tr.reason ? ` (${tr.reason})` : ""}
                </span>
                <span className={tr.pnl >= 0 ? "text-up font-semibold" : "text-down font-semibold"}>
                  {tr.pnl >= 0 ? "+" : ""}{tr.pnlPct.toFixed(2)}% ({tr.barsHeld ?? 0}b)
                </span>
              </button>
            ))}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs">
              <button
                type="button"
                disabled={page <= 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-2 py-0.5 rounded border border-border bg-surface disabled:opacity-40"
              >
                {tx("السابق", "Prev")}
              </button>
              <span className="font-mono text-muted">{page + 1}/{totalPages}</span>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="px-2 py-0.5 rounded border border-border bg-surface disabled:opacity-40"
              >
                {tx("التالي", "Next")}
              </button>
            </div>
          )}
        </div>
      )}

      {tab === "mc" && (
        <div className="p-2 rounded bg-surface border border-border space-y-1 font-mono text-xs">
          {mc.runs > 0 ? (
            <>
              <div className="font-sans font-semibold text-text">
                {tx("محاكاة مونت كارلو (500 سيناريو)", "Monte Carlo Simulation (500 Runs)")}
              </div>
              {mc.samplePaths.length > 0 && mc.samplePaths[0].length > 1 && (
                <svg viewBox="0 0 240 56" className="w-full h-14">
                  {(() => {
                    const all = mc.samplePaths.flat();
                    const mn = Math.min(...all);
                    const mx = Math.max(...all, mn + 1);
                    const steps = Math.max(1, mc.samplePaths[0].length - 1);
                    return mc.samplePaths.map((p, idx) => (
                      <polyline
                        key={idx}
                        fill="none"
                        stroke={idx === 0 ? "#22c55e" : "rgba(124,58,237,0.35)"}
                        strokeWidth={idx === 0 ? "1.6" : "1"}
                        points={p.map((v, i) => `${((i / steps) * 232 + 4).toFixed(1)},${(52 - ((v - mn) / (mx - mn)) * 46).toFixed(1)}`).join(" ")}
                      />
                    ));
                  })()}
                </svg>
              )}
              <div className="flex justify-between">
                <span className="text-muted font-sans">P50 (Median)</span>
                <span>${mc.medianEquity.toFixed(0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted font-sans">P5 / P95</span>
                <span>${mc.p5Equity.toFixed(0)} / ${mc.p95Equity.toFixed(0)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted font-sans">{tx("تراجع 95% / احتمال الخسارة", "95% Max DD / Loss Odds")}</span>
                <span className="text-down">{mc.worstDrawdownP95.toFixed(1)}% / {mc.ruinOrLossOddsPct.toFixed(1)}%</span>
              </div>
            </>
          ) : (
            <div className="text-muted">{tx("يلزم صفقة مغلقة واحدة على الأقل.", "Closed backtest trades required.")}</div>
          )}
        </div>
      )}

      {tab === "optimize" && (
        <div className="space-y-2 p-2 rounded bg-surface border border-border">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={optKeyA}
              onChange={(e) => setOptKeyA(e.target.value)}
              className="rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono"
            >
              {numericDefs.map((d) => (
                <option key={d.key} value={d.key}>{d.label || d.key}</option>
              ))}
            </select>
            {numericDefs.length >= 2 && (
              <select
                value={optKeyB}
                onChange={(e) => setOptKeyB(e.target.value)}
                className="rounded border border-border bg-surface-2 px-1.5 py-0.5 font-mono"
              >
                {numericDefs.map((d) => (
                  <option key={d.key} value={d.key}>{d.label || d.key}</option>
                ))}
              </select>
            )}
            <button
              type="button"
              disabled={optRunning}
              onClick={() => void runOptimizer()}
              className="px-2.5 py-1 rounded bg-accent text-white font-medium disabled:opacity-50"
            >
              {optRunning ? tx("جاري التحسين…", "Optimizing…") : tx("تحسين (16 توليفة)", "Run 2D Sweep")}
            </button>
          </div>
          {optGrid.length > 0 && (
            <div className="grid grid-cols-4 gap-1 font-mono text-xs">
              {optGrid.map((cell, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    onApplyOptimizedInputs?.({
                      [optKeyA]: cell.a,
                      ...(optKeyB && optKeyB !== optKeyA ? { [optKeyB]: cell.b } : {}),
                    })
                  }
                  className={`p-1.5 rounded border text-center transition-colors hover:border-accent ${
                    cell.netPct >= 0 ? "border-up/40 bg-up/10 text-up" : "border-down/40 bg-down/10 text-down"
                  }`}
                  title={tx("انقر لتطبيق هذه المعاملات", "Click to apply parameters")}
                >
                  <div>{cell.a}{optKeyB && optKeyB !== optKeyA ? `×${cell.b}` : ""}</div>
                  <div className="font-bold">{cell.netPct >= 0 ? "+" : ""}{cell.netPct.toFixed(1)}%</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
