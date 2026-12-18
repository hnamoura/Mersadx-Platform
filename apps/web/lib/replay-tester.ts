import { parse as parseMersadScript } from "./scripting/mersadscript/parser";
import {
  evaluate as evaluateMersadScript,
  type Candle,
  type EvalResult,
  type StrategyTrade,
} from "./scripting/mersadscript/evaluator";

export type ReplayScriptOrigin = "builtin" | "custom" | "store";

export interface ReplayTesterScriptOption {
  id: string;
  origin: ReplayScriptOrigin;
  titleEn: string;
  titleAr: string;
  kind: "indicator" | "strategy" | "tool";
  language: "mersadscript" | "js_wasm";
  source: string;
  inputs?: Record<string, number | string | boolean>;
  isPrivateRuntime?: boolean;
}

export interface ReplayTradeEntry {
  id: string;
  side: "buy" | "sell";
  entryTime: number;
  entryPrice: number;
  exitTime?: number;
  exitPrice?: number;
  pnl: number;
  pnlPct: number;
  status: "open" | "closed";
  reason: string;
}

export interface ReplayStepSnapshot {
  mode: "strategy" | "signal_sim";
  stepCount: number;
  totalBars: number;
  currentBar: Candle | null;
  equityCurve: Array<{ time: number; equity: number }>;
  trades: ReplayTradeEntry[];
  netProfit: number;
  netProfitPct: number;
  winRate: number;
  maxDrawdownPct: number;
  totalTrades: number;
  error?: string;
}

export const BUILTIN_REPLAY_TEST_SCRIPTS: ReplayTesterScriptOption[] = [
  {
    id: "builtin-ema-cross-strategy",
    origin: "builtin",
    titleEn: "EMA 9/21 Crossover Strategy",
    titleAr: "استراتيجية تقاطع المتوسطات 9/21",
    kind: "strategy",
    language: "mersadscript",
    source: `expert "EMA 9/21 Replay Strategy" overlay
option capital 10000
option fee 0.05
option size 100
input fast = 9 "Fast EMA" (2..100)
input slow = 21 "Slow EMA" (5..200)

let a = ema(close, fast)
let b = ema(close, slow)

draw a name "Fast" color blue width 2
draw b name "Slow" color yellow width 2

if crossup(a, b) then
  long
end
if crossdown(a, b) then
  short
end`,
  },
  {
    id: "builtin-rsi-reversion-indicator",
    origin: "builtin",
    titleEn: "RSI (14) Reversal Signals",
    titleAr: "إشارات ارتداد القوة النسبية RSI (14)",
    kind: "indicator",
    language: "mersadscript",
    source: `indicator "RSI Reversal Signals" pane
input len = 14 "RSI Length" (2..100)
let r = rsi(close, len)
draw r name "RSI" color purple width 2
if crossup(r, 30) then
  mark below "▲" color mint
end
if crossdown(r, 70) then
  mark above "▼" color rose
end`,
  },
  {
    id: "builtin-bb-breakout-strategy",
    origin: "builtin",
    titleEn: "Bollinger Mean Reversion Expert",
    titleAr: "استراتيجية ارتداد بولينجر",
    kind: "strategy",
    language: "mersadscript",
    source: `expert "Bollinger Reversion" overlay
option capital 10000
option fee 0.05
option size 100
input len = 20 "BB Period" (5..100)
let basis = sma(close, len)
let dev = stdev(close, len) * 2
let upper = basis + dev
let lower = basis - dev
draw upper name "Upper" color rose width 1
draw lower name "Lower" color mint width 1
if crossup(close, lower) then
  long
end
if crossdown(close, upper) then
  short
end`,
  },
  {
    id: "builtin-ema-crossover-indicator",
    origin: "builtin",
    titleEn: "EMA 9/21 Crossover Indicator",
    titleAr: "مؤشر تقاطع المتوسطات 9/21",
    kind: "indicator",
    language: "mersadscript",
    source: `indicator "EMA Crossover" overlay
input fast = 9 "Fast Period" (1..200)
input slow = 21 "Slow Period" (1..400)
let a = ema(close, fast)
let b = ema(close, slow)
draw a name "Fast" color blue width 2
draw b name "Slow" color yellow width 2
if crossup(a, b) then
  mark below "▲" color blue
end
if crossdown(a, b) then
  mark above "▼" color gray
end`,
  },
];

export function filterCandlesByDateRange(
  candles: Candle[],
  startDate?: string,
  endDate?: string
): Candle[] {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const startMs = startDate ? Date.parse(`${startDate}T00:00:00Z`) : Number.NEGATIVE_INFINITY;
  const endMs = endDate ? Date.parse(`${endDate}T23:59:59.999Z`) : Number.POSITIVE_INFINITY;
  const lo = Number.isFinite(startMs) ? startMs : Number.NEGATIVE_INFINITY;
  const hi = Number.isFinite(endMs) ? endMs : Number.POSITIVE_INFINITY;
  return candles
    .filter((c) => c.time >= lo && c.time <= hi)
    .sort((a, b) => a.time - b.time);
}

function computeMaxDrawdownPct(equities: number[]): number {
  let peak = equities[0] ?? 0;
  let maxDd = 0;
  for (const eq of equities) {
    if (eq > peak) peak = eq;
    if (peak > 0) {
      const dd = ((peak - eq) / peak) * 100;
      if (dd > maxDd) maxDd = dd;
    }
  }
  return Number(maxDd.toFixed(2));
}

function buildSnapshotFromEvalResult(
  closedBars: Candle[],
  evalRes: EvalResult,
  initialCapital: number
): ReplayStepSnapshot {
  const totalBars = closedBars.length;
  const currentBar = totalBars > 0 ? closedBars[totalBars - 1] : null;
  const strat = evalRes.strategy;

  // 1) Native Strategy / Expert script path
  if (strat && (strat.trades.length > 0 || strat.equityCurve.length > 0)) {
    const trades: ReplayTradeEntry[] = strat.trades.map((tr: StrategyTrade, idx: number) => ({
      id: `st-${idx}-${tr.entryTime}`,
      side: tr.side,
      entryTime: tr.entryTime,
      entryPrice: tr.entryPrice,
      exitTime: tr.exitTime,
      exitPrice: tr.exitPrice,
      pnl: Number(tr.pnl.toFixed(2)),
      pnlPct: Number(tr.pnlPct.toFixed(2)),
      status: "closed",
      reason: tr.reason ?? "signal",
    }));

    const curveValues = strat.equityCurve.length > 0 ? strat.equityCurve : [initialCapital];
    const equityCurve = closedBars.map((bar, idx) => ({
      time: bar.time,
      equity: Number((curveValues[Math.min(idx, curveValues.length - 1)] ?? initialCapital).toFixed(2)),
    }));
    const lastEq = equityCurve[equityCurve.length - 1]?.equity ?? initialCapital;
    const netProfit = Number((lastEq - initialCapital).toFixed(2));
    const netProfitPct = initialCapital > 0 ? Number(((netProfit / initialCapital) * 100).toFixed(2)) : 0;
    return {
      mode: "strategy",
      stepCount: totalBars,
      totalBars,
      currentBar,
      equityCurve,
      trades,
      netProfit,
      netProfitPct,
      winRate: Number(strat.winRate.toFixed(2)),
      maxDrawdownPct: Number(strat.maxDrawdownPct.toFixed(2)),
      totalTrades: strat.totalTrades,
    };
  }

  // 2) Indicator signal simulation path (markers below = buy/long, markers above = sell/short)
  const markersByTime = new Map<number, Array<"above" | "below">>();
  for (const m of evalRes.markers ?? []) {
    const arr = markersByTime.get(m.time) ?? [];
    arr.push(m.position);
    markersByTime.set(m.time, arr);
  }

  let balance = initialCapital;
  let openPos: { side: "buy" | "sell"; entryTime: number; entryPrice: number; qty: number } | null = null;
  const trades: ReplayTradeEntry[] = [];
  const equityCurve: Array<{ time: number; equity: number }> = [];

  for (let i = 0; i < closedBars.length; i++) {
    const bar = closedBars[i];
    const sigs = markersByTime.get(bar.time) ?? [];
    for (const pos of sigs) {
      const nextSide: "buy" | "sell" = pos === "below" ? "buy" : "sell";
      if (openPos && openPos.side !== nextSide) {
        const pnl =
          (openPos.side === "buy" ? bar.close - openPos.entryPrice : openPos.entryPrice - bar.close) * openPos.qty;
        const notional = openPos.entryPrice * openPos.qty;
        const pnlPct = notional > 0 ? (pnl / notional) * 100 : 0;
        balance += pnl;
        trades.push({
          id: `ind-${trades.length}-${openPos.entryTime}`,
          side: openPos.side,
          entryTime: openPos.entryTime,
          entryPrice: openPos.entryPrice,
          exitTime: bar.time,
          exitPrice: bar.close,
          pnl: Number(pnl.toFixed(2)),
          pnlPct: Number(pnlPct.toFixed(2)),
          status: "closed",
          reason: "indicator_signal",
        });
        openPos = null;
      }
      if (!openPos && bar.close > 0 && balance > 0) {
        const qty = balance / bar.close;
        openPos = { side: nextSide, entryTime: bar.time, entryPrice: bar.close, qty };
      }
    }

    const openPnl = openPos
      ? (openPos.side === "buy" ? bar.close - openPos.entryPrice : openPos.entryPrice - bar.close) * openPos.qty
      : 0;
    equityCurve.push({ time: bar.time, equity: Number((balance + openPnl).toFixed(2)) });
  }

  if (openPos && currentBar) {
    const openPnl =
      (openPos.side === "buy" ? currentBar.close - openPos.entryPrice : openPos.entryPrice - currentBar.close) *
      openPos.qty;
    const notional = openPos.entryPrice * openPos.qty;
    trades.push({
      id: `ind-open-${openPos.entryTime}`,
      side: openPos.side,
      entryTime: openPos.entryTime,
      entryPrice: openPos.entryPrice,
      exitTime: currentBar.time,
      exitPrice: currentBar.close,
      pnl: Number(openPnl.toFixed(2)),
      pnlPct: Number((notional > 0 ? (openPnl / notional) * 100 : 0).toFixed(2)),
      status: "open",
      reason: "open_position",
    });
  }

  const closedOnly = trades.filter((t) => t.status === "closed");
  const wins = closedOnly.filter((t) => t.pnl > 0).length;
  const lastEq = equityCurve[equityCurve.length - 1]?.equity ?? initialCapital;
  const netProfit = Number((lastEq - initialCapital).toFixed(2));
  const netProfitPct = initialCapital > 0 ? Number(((netProfit / initialCapital) * 100).toFixed(2)) : 0;

  return {
    mode: "signal_sim",
    stepCount: totalBars,
    totalBars,
    currentBar,
    equityCurve,
    trades,
    netProfit,
    netProfitPct,
    winRate: closedOnly.length > 0 ? Number(((wins / closedOnly.length) * 100).toFixed(2)) : 0,
    maxDrawdownPct: computeMaxDrawdownPct(equityCurve.map((p) => p.equity)),
    totalTrades: closedOnly.length,
  };
}

/**
 * Evaluate a script strictly on closed bars `[0..stepCount)` to guarantee zero look-ahead
 * during Replay Indicator Testing.
 */
export function evaluateReplayStep(
  rangeCandles: Candle[],
  stepCount: number,
  script: ReplayTesterScriptOption,
  initialCapital = 10000
): ReplayStepSnapshot {
  const safeCount = Math.max(1, Math.min(stepCount, rangeCandles.length));
  const closedBars = rangeCandles.slice(0, safeCount);
  if (closedBars.length === 0) {
    return {
      mode: "signal_sim",
      stepCount: 0,
      totalBars: 0,
      currentBar: null,
      equityCurve: [],
      trades: [],
      netProfit: 0,
      netProfitPct: 0,
      winRate: 0,
      maxDrawdownPct: 0,
      totalTrades: 0,
      error: "No bars in selected date range",
    };
  }

  if (script.isPrivateRuntime || script.language !== "mersadscript") {
    return {
      mode: "signal_sim",
      stepCount: closedBars.length,
      totalBars: closedBars.length,
      currentBar: closedBars[closedBars.length - 1],
      equityCurve: closedBars.map((b) => ({ time: b.time, equity: initialCapital })),
      trades: [],
      netProfit: 0,
      netProfitPct: 0,
      winRate: 0,
      maxDrawdownPct: 0,
      totalTrades: 0,
      error: "Only local MersadScript indicators/strategies can step client-side in Replay",
    };
  }

  try {
    const ast = parseMersadScript(script.source);
    const evalRes = evaluateMersadScript(ast, closedBars, script.inputs ?? {});
    return buildSnapshotFromEvalResult(closedBars, evalRes, initialCapital);
  } catch (err: any) {
    return {
      mode: "signal_sim",
      stepCount: closedBars.length,
      totalBars: closedBars.length,
      currentBar: closedBars[closedBars.length - 1],
      equityCurve: closedBars.map((b) => ({ time: b.time, equity: initialCapital })),
      trades: [],
      netProfit: 0,
      netProfitPct: 0,
      winRate: 0,
      maxDrawdownPct: 0,
      totalTrades: 0,
      error: String(err?.message || err || "Failed to evaluate script"),
    };
  }
}
