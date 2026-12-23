"use client";

import * as React from "react";
import type { StrategyReport, StrategyTrade, Candle } from "@/lib/scripting/mersadscript/evaluator";
import type { ScriptInputDef } from "@/lib/store";
import { scriptEngine, type ScriptLanguage } from "@/lib/scripting/engine";
import {
  computeBuyAndHoldBenchmark,
  computeLongShortBreakdown,
  type HistogramBin,
} from "@/lib/strategy-analytics";
import { TradeDistributionHistogram } from "@/components/scripting/TradeDistributionHistogram";
import { PropChallengeSimulator } from "@/components/challenges/PropChallengeSimulator";
import { EdgeWhatIfPanel } from "@/components/journal/JournalAnalyticsCards";
import { fromStrategyTrades } from "@/lib/edge-whatif-analytics";
import { useLocale } from "@/lib/locale";
import { Download, Sliders, Activity, ListChecks, TrendingUp, Bell, Forward, X } from "lucide-react";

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

type TesterTab = "overview" | "equity" | "edge" | "trades" | "mc" | "optimize";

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
  const [selectedBin, setSelectedBin] = React.useState<HistogramBin | null>(null);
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

  const initialCapital = React.useMemo(
    () => Math.max(100, strategy.equityCurve[0] ?? 10000),
    [strategy.equityCurve]
  );

  const lsBreakdown = React.useMemo(
    () => computeLongShortBreakdown(strategy, initialCapital),
    [strategy, initialCapital]
  );

  const bhBenchmark = React.useMemo(
    () => computeBuyAndHoldBenchmark(strategy, candles),
    [strategy, candles]
  );

  const drawdownCurve = React.useMemo(() => {
    let peak = strategy.equityCurve[0] ?? 10000;
    return strategy.equityCurve.map((eq) => {
      if (eq > peak) peak = eq;
      return peak > 0 ? Number((((peak - eq) / peak) * 100).toFixed(2)) : 0;
    });
  }, [strategy.equityCurve]);

  const normalizedStrategyTrades = React.useMemo(
    () => fromStrategyTrades(strategy.trades),
    [strategy.trades]
  );

  const tradeReturnsPct = React.useMemo(
    () =>
      strategy.trades.map((tr) =>
        Number.isFinite(tr.pnlPct) ? tr.pnlPct : 0
      ),
    [strategy.trades]
  );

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

  const handleSelectBin = (bin: HistogramBin | null) => {
    setSelectedBin(bin);
    setPage(0);
    if (bin) {
      setTab("trades");
    }
  };

  const filteredTrades = React.useMemo(() => {
    const sourceList = selectedBin
      ? selectedBin.tradeIndices
          .map((i) => strategy.trades[i])
          .filter((tr): tr is StrategyTrade => Boolean(tr))
      : strategy.trades;
    return [...sourceList].reverse();
  }, [strategy.trades, selectedBin]);

  const perPage = compact ? 8 : 12;
  const totalPages = Math.max(1, Math.ceil(filteredTrades.length / perPage));
  const visibleTrades = filteredTrades.slice(page * perPage, (page + 1) * perPage);

  const fmtMoney = (v: number, hasTrades = true) => {
    if (!hasTrades) return "—";
    const sign = v > 0 ? "+" : v < 0 ? "-" : "";
    return `${sign}$${Math.abs(v).toFixed(2)}`;
  };

  return (
    <div className="@container space-y-2.5 text-xs">
      {/* Action Header & Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1 flex-wrap">
          {(
            [
              { id: "overview", ar: "نظرة عامة", en: "Overview", icon: Activity },
              { id: "equity", ar: "منحنى العائد", en: "Equity + DD", icon: TrendingUp },
              { id: "edge", ar: "الأفضلية وماذا-لو", en: "Edge / What-If", icon: Sliders },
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
                data-testid={`strategy-tab-${t.id}`}
                onClick={() => setTab(t.id)}
                className={`px-2 py-1 rounded text-xs flex items-center gap-1 transition-colors ${
                  tab === t.id
                    ? "glass-chip-active font-semibold"
                    : "glass-chip text-muted hover:text-text"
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
                  : "glass-chip text-muted hover:text-text"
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
              className="px-2 py-1 rounded glass-chip text-xs text-muted hover:text-accent flex items-center gap-1"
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
          <div className={`grid ${compact ? "grid-cols-2 @[560px]:grid-cols-6" : "grid-cols-2 sm:grid-cols-4"} gap-1.5 font-mono text-xs tabular-nums`}>
            <div className="p-1.5 rounded glass-surface border border-border">
              <div className="text-muted font-sans">{tx("صافي الربح", "Net Profit")}</div>
              <div dir="ltr" className={strategy.netProfitPct >= 0 ? "text-up font-bold" : "text-down font-bold"}>
                {strategy.netProfitPct >= 0 ? "+" : ""}{strategy.netProfitPct}% (${strategy.netProfit})
              </div>
            </div>
            <div className="p-1.5 rounded glass-surface border border-border">
              <div className="text-muted font-sans">{tx("نسبة النجاح / الصفقات", "Win Rate / Trades")}</div>
              <div dir="ltr">{strategy.winRate.toFixed(1)}% · {strategy.totalTrades}</div>
            </div>
            <div className="p-1.5 rounded glass-surface border border-border">
              <div className="text-muted font-sans">{tx("معامل الربح", "Profit Factor")}</div>
              <div dir="ltr">{strategy.profitFactor.toFixed(2)}</div>
            </div>
            <div className="p-1.5 rounded glass-surface border border-border">
              <div className="text-muted font-sans">{tx("أقصى تراجع", "Max Drawdown")}</div>
              <div dir="ltr" className="text-down">{strategy.maxDrawdownPct.toFixed(2)}%</div>
            </div>
            <div className="p-1.5 rounded glass-surface border border-border">
              <div className="text-muted font-sans">{tx("شارب / سورتينو", "Sharpe / Sortino")}</div>
              <div dir="ltr">{strategy.sharpeRatio.toFixed(2)} / {strategy.sortinoRatio.toFixed(2)}</div>
            </div>
            <div className="p-1.5 rounded glass-surface border border-border">
              <div className="text-muted font-sans">{tx("كالمار / احتفاظ", "Calmar / Avg Bars")}</div>
              <div dir="ltr">{strategy.calmarRatio.toFixed(2)} · {strategy.avgBarsInTrade.toFixed(1)}b</div>
            </div>
            <div className="p-1.5 rounded glass-surface border border-border">
              <div className="text-muted font-sans">{tx("تتابع فوز / خسارة", "Consec W / L")}</div>
              <div dir="ltr">
                <span className="text-up">{strategy.maxConsecutiveWins}W</span> /{" "}
                <span className="text-down">{strategy.maxConsecutiveLosses}L</span>
              </div>
            </div>
            <div className="p-1.5 rounded glass-surface border border-border">
              <div className="text-muted font-sans">{tx("الألفا مقابل الاحتفاظ", "Alpha vs B&H")}</div>
              <div dir="ltr" className={bhBenchmark.outperforms ? "text-up font-semibold" : "text-down font-semibold"}>
                {bhBenchmark.alphaPct >= 0 ? "+" : ""}{bhBenchmark.alphaPct.toFixed(2)}%
              </div>
            </div>
          </div>

          {/* Long vs Short Breakdown Table */}
          <div
            data-testid="strategy-ls-breakdown"
            className="rounded-lg glass-surface border border-border overflow-x-auto"
          >
            <table className="w-full text-xs tabular-nums">
              <thead className="border-b border-border text-muted">
                <tr>
                  <th className="py-1.5 px-2.5 text-start font-medium">{tx("المؤشر", "Metric")}</th>
                  <th className="py-1.5 px-2.5 text-end font-medium">{tx("الكل", "All")}</th>
                  <th className="py-1.5 px-2.5 text-end font-medium text-up">{tx("شراء", "Long")}</th>
                  <th className="py-1.5 px-2.5 text-end font-medium text-down">{tx("بيع", "Short")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/50 font-mono">
                <tr>
                  <td className="py-1 px-2.5 font-sans text-muted">{tx("عدد الصفقات", "Trades")}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end text-text">{lsBreakdown.all.trades}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end text-text">{lsBreakdown.long.trades}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end text-text">{lsBreakdown.short.trades}</td>
                </tr>
                <tr>
                  <td className="py-1 px-2.5 font-sans text-muted">{tx("نسبة النجاح", "Win Rate")}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end">{lsBreakdown.all.trades > 0 ? `${lsBreakdown.all.winRate.toFixed(1)}%` : "—"}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end">{lsBreakdown.long.trades > 0 ? `${lsBreakdown.long.winRate.toFixed(1)}%` : "—"}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end">{lsBreakdown.short.trades > 0 ? `${lsBreakdown.short.winRate.toFixed(1)}%` : "—"}</td>
                </tr>
                <tr>
                  <td className="py-1 px-2.5 font-sans text-muted">{tx("صافي الربح", "Net Profit")}</td>
                  <td dir="ltr" className={`py-1 px-2.5 text-end font-semibold ${lsBreakdown.all.netProfit >= 0 ? "text-up" : "text-down"}`}>
                    {fmtMoney(lsBreakdown.all.netProfit, lsBreakdown.all.trades > 0)}
                  </td>
                  <td dir="ltr" className={`py-1 px-2.5 text-end font-semibold ${lsBreakdown.long.netProfit >= 0 ? "text-up" : "text-down"}`}>
                    {fmtMoney(lsBreakdown.long.netProfit, lsBreakdown.long.trades > 0)}
                  </td>
                  <td dir="ltr" className={`py-1 px-2.5 text-end font-semibold ${lsBreakdown.short.netProfit >= 0 ? "text-up" : "text-down"}`}>
                    {fmtMoney(lsBreakdown.short.netProfit, lsBreakdown.short.trades > 0)}
                  </td>
                </tr>
                <tr>
                  <td className="py-1 px-2.5 font-sans text-muted">{tx("معامل الربح", "Profit Factor")}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end">{lsBreakdown.all.trades > 0 ? lsBreakdown.all.profitFactor.toFixed(2) : "—"}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end">{lsBreakdown.long.trades > 0 ? lsBreakdown.long.profitFactor.toFixed(2) : "—"}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end">{lsBreakdown.short.trades > 0 ? lsBreakdown.short.profitFactor.toFixed(2) : "—"}</td>
                </tr>
                <tr>
                  <td className="py-1 px-2.5 font-sans text-muted">{tx("التوقع الرياضي", "Expectancy")}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end">{fmtMoney(lsBreakdown.all.expectancy, lsBreakdown.all.trades > 0)}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end">{fmtMoney(lsBreakdown.long.expectancy, lsBreakdown.long.trades > 0)}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end">{fmtMoney(lsBreakdown.short.expectancy, lsBreakdown.short.trades > 0)}</td>
                </tr>
                <tr>
                  <td className="py-1 px-2.5 font-sans text-muted">{tx("أقصى تراجع", "Max DD")}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end text-down">{lsBreakdown.all.trades > 0 ? `${lsBreakdown.all.maxDrawdownPct.toFixed(2)}%` : "—"}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end text-down">{lsBreakdown.long.trades > 0 ? `${lsBreakdown.long.maxDrawdownPct.toFixed(2)}%` : "—"}</td>
                  <td dir="ltr" className="py-1 px-2.5 text-end text-down">{lsBreakdown.short.trades > 0 ? `${lsBreakdown.short.maxDrawdownPct.toFixed(2)}%` : "—"}</td>
                </tr>
              </tbody>
            </table>
          </div>

          {/* PnL % / R-Multiple Trade Distribution Histogram */}
          <TradeDistributionHistogram
            trades={strategy.trades}
            selectedBinIndex={selectedBin?.index ?? null}
            onSelectBin={handleSelectBin}
            compact={compact}
          />

          {strategy.monthlyReturns.length > 0 && (
            <div className="p-2 rounded glass-surface border border-border space-y-1">
              <div className="font-semibold text-xs text-muted">{tx("العائد الشهري", "Monthly Returns")}</div>
              <div className="flex flex-wrap gap-1 font-mono text-xs tabular-nums">
                {strategy.monthlyReturns.slice(-12).map((m) => (
                  <span
                    key={m.month}
                    dir="ltr"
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
          <div className="p-2.5 rounded-lg glass-surface border border-border space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
              <span>{tx("منحنى حقوق الملكية مقابل الشراء والاحتفاظ", "Equity Curve vs Buy & Hold")}</span>
              <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tabular-nums">
                <span
                  data-testid="strategy-alpha-badge"
                  dir="ltr"
                  className={`px-1.5 py-0.5 rounded border font-semibold ${
                    bhBenchmark.outperforms
                      ? "border-up/40 bg-up/10 text-up"
                      : "border-down/40 bg-down/10 text-down"
                  }`}
                >
                  Alpha: {bhBenchmark.alphaPct >= 0 ? "+" : ""}{bhBenchmark.alphaPct.toFixed(2)}%
                </span>
                <span dir="ltr" className="text-amber-400">
                  B&H: {bhBenchmark.buyHoldReturnPct >= 0 ? "+" : ""}{bhBenchmark.buyHoldReturnPct.toFixed(2)}%
                  {bhBenchmark.isExactCurve ? "" : " (linear)"}
                </span>
                <span dir="ltr" className="text-muted">
                  B&H DD: -{bhBenchmark.buyHoldMaxDrawdownPct.toFixed(2)}%
                </span>
              </div>
            </div>
            <div dir="ltr">
              <svg viewBox="0 0 280 76" className="w-full h-20 block">
                {(() => {
                  const pts = strategy.equityCurve;
                  const bhPts = bhBenchmark.buyHoldCurve;
                  const mn = Math.min(...pts, ...bhPts);
                  const mx = Math.max(...pts, ...bhPts, mn + 1);
                  const sp = mx - mn;
                  const toY = (v: number) => 68 - ((v - mn) / sp) * 60;
                  const stratPoly = pts
                    .map((v, idx) => `${((idx / Math.max(1, pts.length - 1)) * 272 + 4).toFixed(1)},${toY(v).toFixed(1)}`)
                    .join(" ");
                  const bhPoly = bhPts
                    .map((v, idx) => `${((idx / Math.max(1, bhPts.length - 1)) * 272 + 4).toFixed(1)},${toY(v).toFixed(1)}`)
                    .join(" ");
                  return (
                    <>
                      <polyline
                        data-testid="strategy-bh-curve"
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="1.3"
                        strokeDasharray="4 3"
                        points={bhPoly}
                      />
                      <polyline fill="none" stroke="#22c55e" strokeWidth="1.8" points={stratPoly} />
                    </>
                  );
                })()}
              </svg>
            </div>
          </div>
          <div className="p-2.5 rounded-lg glass-surface border border-border">
            <div className="text-xs text-muted mb-1">{tx("تراجع القمة (Underwater DD%)", "Underwater Drawdown %")}</div>
            <div dir="ltr">
              <svg viewBox="0 0 280 48" className="w-full h-12 block">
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
        </div>
      )}

      {tab === "edge" && (
        <EdgeWhatIfPanel
          trades={normalizedStrategyTrades}
          startingEquity={initialCapital}
          compact={compact}
        />
      )}

      {tab === "trades" && (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
            <div className="flex flex-wrap items-center gap-2">
              <span>{tx("سجل صفقات الباك-تست (انقر للانتقال للشمعة)", "Backtest Trades (click row to jump)")}</span>
              {selectedBin && (
                <button
                  type="button"
                  data-testid="clear-histogram-filter"
                  onClick={() => {
                    setSelectedBin(null);
                    setPage(0);
                  }}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded glass-chip-active text-[11px] tabular-nums"
                >
                  <span dir="ltr">{selectedBin.label} ({selectedBin.count})</span>
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => downloadTrades("csv")}
                className="px-1.5 py-0.5 rounded glass-chip text-text flex items-center gap-1"
              >
                <Download className="w-3 h-3" /> CSV
              </button>
              <button
                type="button"
                onClick={() => downloadTrades("json")}
                className="px-1.5 py-0.5 rounded glass-chip text-text"
              >
                JSON
              </button>
            </div>
          </div>
          <div dir="ltr" className="max-h-40 overflow-y-auto divide-y divide-border/50 text-xs font-mono tabular-nums">
            {visibleTrades.map((tr, idx) => (
              <button
                key={`${tr.entryTime}-${idx}`}
                type="button"
                data-testid={`strategy-trade-row-${idx}`}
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
            {visibleTrades.length === 0 && (
              <div className="py-4 text-center text-muted font-sans">
                {tx("لا توجد صفقات مطابقة.", "No matching trades.")}
              </div>
            )}
          </div>
          {totalPages > 1 && (
            <div className="flex items-center justify-between text-xs tabular-nums">
              <button
                type="button"
                disabled={page <= 0}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
                className="px-2 py-0.5 rounded glass-chip disabled:opacity-40"
              >
                {tx("السابق", "Prev")}
              </button>
              <span dir="ltr" className="font-mono text-muted">{page + 1}/{totalPages}</span>
              <button
                type="button"
                disabled={page + 1 >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                className="px-2 py-0.5 rounded glass-chip disabled:opacity-40"
              >
                {tx("التالي", "Next")}
              </button>
            </div>
          )}
        </div>
      )}

      {tab === "mc" && (
        <PropChallengeSimulator
          tradeReturnsPct={tradeReturnsPct}
          liveAccount={{
            equity: strategy.equityCurve[strategy.equityCurve.length - 1] ?? initialCapital,
            balance: strategy.equityCurve[strategy.equityCurve.length - 1] ?? initialCapital,
            peakEquity: Math.max(...strategy.equityCurve, initialCapital),
            initialBalance: initialCapital,
          }}
          compact={compact}
          hideLiveMeters
        />
      )}

      {tab === "optimize" && (
        <div className="space-y-2 p-2.5 rounded-lg glass-surface border border-border">
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={optKeyA}
              onChange={(e) => setOptKeyA(e.target.value)}
              className="rounded glass-input px-1.5 py-0.5 font-mono"
            >
              {numericDefs.map((d) => (
                <option key={d.key} value={d.key}>{d.label || d.key}</option>
              ))}
            </select>
            {numericDefs.length >= 2 && (
              <select
                value={optKeyB}
                onChange={(e) => setOptKeyB(e.target.value)}
                className="rounded glass-input px-1.5 py-0.5 font-mono"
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
            <div className="grid grid-cols-4 gap-1 font-mono text-xs tabular-nums">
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
                  <div dir="ltr">{cell.a}{optKeyB && optKeyB !== optKeyA ? `×${cell.b}` : ""}</div>
                  <div dir="ltr" className="font-bold">{cell.netPct >= 0 ? "+" : ""}{cell.netPct.toFixed(1)}%</div>
                </button>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
