import type { Candle, StrategyReport, StrategyTrade } from "@/lib/scripting/mersadscript/evaluator";

export interface SideBreakdownMetrics {
  trades: number;
  wins: number;
  losses: number;
  winRate: number; // 0..100
  netProfit: number; // $
  netProfitPct: number; // % of initialCapital
  grossProfit: number; // $
  grossLoss: number; // $ (positive magnitude)
  profitFactor: number; // grossProfit / grossLoss (99.99 cap if grossLoss === 0 && grossProfit > 0; 0 if no wins)
  avgWin: number; // $
  avgLoss: number; // $ (negative or 0)
  maxDrawdownPct: number; // % peak-to-trough on side-isolated equity curve
  expectancy: number; // (WR * avgWin) + ((1 - WR) * avgLoss) in $
  avgBarsHeld: number;
}

export interface LongShortBreakdown {
  all: SideBreakdownMetrics;
  long: SideBreakdownMetrics;
  short: SideBreakdownMetrics;
}

export type HistogramMode = "pnlPct" | "rMultiple";

export interface HistogramBin {
  index: number;
  min: number; // inclusive lower bound
  max: number; // exclusive upper bound (inclusive on last bin)
  label: string; // e.g. "+1.0%..+2.0%" or "-1.0R..0.0R"
  count: number;
  pctOfTrades: number; // 0..100
  isPositive: boolean; // midpoint >= 0
  tradeIndices: number[]; // indices into StrategyReport.trades for click-filter
}

export interface TradeDistributionHistogramData {
  mode: HistogramMode;
  bins: HistogramBin[];
  totalTrades: number;
  mean: number;
  median: number;
  stdDev: number;
  maxBinCount: number;
  zeroBinPositionPct: number; // 0..100 x-position for dashed 0-line
  rUnitBasis: "avgLoss" | "fallback1Pct";
}

export interface BuyHoldBenchmarkData {
  buyHoldCurve: number[]; // aligned to strategy.equityCurve.length
  buyHoldReturnPct: number;
  strategyReturnPct: number;
  alphaPct: number; // strategyReturnPct - buyHoldReturnPct
  buyHoldMaxDrawdownPct: number;
  outperforms: boolean;
  isExactCurve: boolean; // true when computed from candles[]
}

function round2(n: number): number {
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

function computeSideMetrics(
  subset: readonly StrategyTrade[],
  initialCapital: number,
  overrideMaxDdPct?: number
): SideBreakdownMetrics {
  const n = subset.length;
  if (n === 0) {
    return {
      trades: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
      netProfit: 0,
      netProfitPct: 0,
      grossProfit: 0,
      grossLoss: 0,
      profitFactor: 0,
      avgWin: 0,
      avgLoss: 0,
      maxDrawdownPct: 0,
      expectancy: 0,
      avgBarsHeld: 0,
    };
  }

  let wins = 0;
  let losses = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let netProfit = 0;
  let barsSum = 0;

  for (const tr of subset) {
    const pnl = Number.isFinite(tr.pnl) ? tr.pnl : 0;
    netProfit += pnl;
    barsSum += tr.barsHeld ?? 0;
    if (pnl > 0) {
      wins += 1;
      grossProfit += pnl;
    } else if (pnl < 0) {
      losses += 1;
      grossLoss += Math.abs(pnl);
    }
  }

  const base = Math.max(1e-6, initialCapital);
  const winRate = (wins / n) * 100;
  const avgWin = wins > 0 ? grossProfit / wins : 0;
  const avgLoss = losses > 0 ? -grossLoss / losses : 0;
  const profitFactor =
    grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99.99 : 0;
  const expectancy = (wins / n) * avgWin + (losses / n) * avgLoss;

  let maxDdPct = 0;
  if (typeof overrideMaxDdPct === "number" && Number.isFinite(overrideMaxDdPct)) {
    maxDdPct = overrideMaxDdPct;
  } else {
    const ordered = [...subset].sort((a, b) => a.exitTime - b.exitTime);
    let eq = base;
    let peak = base;
    for (const tr of ordered) {
      eq += Number.isFinite(tr.pnl) ? tr.pnl : 0;
      if (eq > peak) peak = eq;
      const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
      if (dd > maxDdPct) maxDdPct = dd;
    }
  }

  return {
    trades: n,
    wins,
    losses,
    winRate: round2(winRate),
    netProfit: round2(netProfit),
    netProfitPct: round2((netProfit / base) * 100),
    grossProfit: round2(grossProfit),
    grossLoss: round2(grossLoss),
    profitFactor: round2(Math.min(99.99, profitFactor)),
    avgWin: round2(avgWin),
    avgLoss: round2(avgLoss),
    maxDrawdownPct: round2(maxDdPct),
    expectancy: round2(expectancy),
    avgBarsHeld: round2(barsSum / n),
  };
}

export function computeLongShortBreakdown(
  report: StrategyReport,
  initialCapital?: number
): LongShortBreakdown {
  const base =
    typeof initialCapital === "number" && Number.isFinite(initialCapital) && initialCapital > 0
      ? initialCapital
      : Math.max(100, report.equityCurve[0] ?? 10000);

  const longs = report.trades.filter((t) => t.side === "buy");
  const shorts = report.trades.filter((t) => t.side === "sell");
  const allDdOverride = report.equityCurve.length > 1 ? report.maxDrawdownPct : undefined;

  return {
    all: computeSideMetrics(report.trades, base, allDdOverride),
    long: computeSideMetrics(longs, base),
    short: computeSideMetrics(shorts, base),
  };
}

function niceStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
  const exp = Math.floor(Math.log10(rawStep));
  const mag = Math.pow(10, exp);
  const norm = rawStep / mag;
  let nice: number;
  if (norm <= 1) nice = 1;
  else if (norm <= 2) nice = 2;
  else if (norm <= 2.5) nice = 2.5;
  else if (norm <= 5) nice = 5;
  else nice = 10;
  return nice * mag;
}

function formatEdge(val: number, mode: HistogramMode): string {
  const abs = Math.abs(val);
  const decimals = abs >= 10 ? 0 : abs >= 1 || abs === 0 ? 1 : 2;
  const fixed = Math.abs(val) < 1e-9 ? "0" : val.toFixed(decimals);
  const sign = val > 1e-9 ? "+" : "";
  return mode === "pnlPct" ? `${sign}${fixed}%` : `${sign}${fixed}R`;
}

export function computeTradeDistributionHistogram(
  trades: readonly StrategyTrade[],
  mode: HistogramMode,
  maxBins = 15
): TradeDistributionHistogramData {
  const n = trades.length;
  const losingAbs = trades
    .filter((t) => Number.isFinite(t.pnl) && t.pnl < 0)
    .map((t) => Math.abs(t.pnl));
  const avgLossAbs =
    losingAbs.length > 0 ? losingAbs.reduce((s, v) => s + v, 0) / losingAbs.length : 0;
  const rUnitBasis: "avgLoss" | "fallback1Pct" =
    avgLossAbs > 0 ? "avgLoss" : "fallback1Pct";

  if (n === 0) {
    return {
      mode,
      bins: [],
      totalTrades: 0,
      mean: 0,
      median: 0,
      stdDev: 0,
      maxBinCount: 0,
      zeroBinPositionPct: 50,
      rUnitBasis,
    };
  }

  const values = trades.map((t) => {
    if (mode === "pnlPct") {
      return Number.isFinite(t.pnlPct) ? t.pnlPct : 0;
    }
    if (avgLossAbs > 0) {
      return (Number.isFinite(t.pnl) ? t.pnl : 0) / avgLossAbs;
    }
    return Number.isFinite(t.pnlPct) ? t.pnlPct : 0;
  });

  const mean = values.reduce((s, v) => s + v, 0) / n;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(n / 2);
  const median = n % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
  const variance = values.reduce((s, v) => s + (v - mean) * (v - mean), 0) / n;
  const stdDev = Math.sqrt(variance);

  const minVal = sorted[0];
  const maxVal = sorted[n - 1];

  if (Math.abs(maxVal - minVal) < 1e-9) {
    const low = minVal - 0.5;
    const high = maxVal + 0.5;
    const zeroPos =
      high > low ? Math.max(0, Math.min(100, ((0 - low) / (high - low)) * 100)) : 50;
    return {
      mode,
      bins: [
        {
          index: 0,
          min: round2(low),
          max: round2(high),
          label: `${formatEdge(low, mode)}..${formatEdge(high, mode)}`,
          count: n,
          pctOfTrades: 100,
          isPositive: minVal >= 0,
          tradeIndices: Array.from({ length: n }, (_, i) => i),
        },
      ],
      totalTrades: n,
      mean: round2(mean),
      median: round2(median),
      stdDev: 0,
      maxBinCount: n,
      zeroBinPositionPct: round2(zeroPos),
      rUnitBasis,
    };
  }

  const clampedMaxBins = Math.max(7, Math.min(30, maxBins));
  const targetK = Math.max(7, Math.min(clampedMaxBins, Math.ceil(Math.log2(n) + 1)));
  let step = niceStep((maxVal - minVal) / targetK);

  let rangeMin: number;
  let rangeMax: number;
  if (minVal < 0 && maxVal > 0) {
    // Anchor edges around 0 so zero sits cleanly on a bin boundary.
    let negBins = Math.ceil(Math.abs(minVal) / step);
    let posBins = Math.ceil(maxVal / step);
    while (negBins + posBins > clampedMaxBins) {
      step = niceStep(step * 1.6);
      negBins = Math.ceil(Math.abs(minVal) / step);
      posBins = Math.ceil(maxVal / step);
    }
    rangeMin = -negBins * step;
    rangeMax = posBins * step;
  } else {
    rangeMin = Math.floor(minVal / step) * step;
    rangeMax = Math.ceil(maxVal / step) * step;
    if (rangeMax <= maxVal) rangeMax += step;
    while (Math.round((rangeMax - rangeMin) / step) > clampedMaxBins) {
      step = niceStep(step * 1.6);
      rangeMin = Math.floor(minVal / step) * step;
      rangeMax = Math.ceil(maxVal / step) * step;
    }
  }

  const binCount = Math.max(1, Math.round((rangeMax - rangeMin) / step));
  const bins: HistogramBin[] = Array.from({ length: binCount }, (_, idx) => {
    const bMin = rangeMin + idx * step;
    const bMax = rangeMin + (idx + 1) * step;
    const midpoint = (bMin + bMax) / 2;
    return {
      index: idx,
      min: Number(bMin.toFixed(4)),
      max: Number(bMax.toFixed(4)),
      label: `${formatEdge(bMin, mode)}..${formatEdge(bMax, mode)}`,
      count: 0,
      pctOfTrades: 0,
      isPositive: midpoint >= 0,
      tradeIndices: [],
    };
  });

  for (let i = 0; i < n; i++) {
    const v = values[i];
    let idx = Math.floor((v - rangeMin) / step);
    if (idx < 0) idx = 0;
    if (idx >= binCount) idx = binCount - 1;
    bins[idx].count += 1;
    bins[idx].tradeIndices.push(i);
  }

  let maxBinCount = 0;
  for (const b of bins) {
    b.pctOfTrades = round2((b.count / n) * 100);
    if (b.count > maxBinCount) maxBinCount = b.count;
  }

  const zeroBinPositionPct = Math.max(
    0,
    Math.min(100, ((0 - rangeMin) / Math.max(1e-9, rangeMax - rangeMin)) * 100)
  );

  return {
    mode,
    bins,
    totalTrades: n,
    mean: round2(mean),
    median: round2(median),
    stdDev: round2(stdDev),
    maxBinCount,
    zeroBinPositionPct: round2(zeroBinPositionPct),
    rUnitBasis,
  };
}

export function computeBuyAndHoldBenchmark(
  report: StrategyReport,
  candles?: readonly Candle[]
): BuyHoldBenchmarkData {
  const eq0 = Math.max(1e-6, report.equityCurve[0] ?? 10000);
  const targetLen = Math.max(2, report.equityCurve.length);
  const strategyReturnPct = round2(report.netProfitPct);

  if (candles && candles.length >= 2) {
    const firstClose = candles[0].close > 0 ? candles[0].close : 1;
    const rawCurve: number[] = [];
    let peak = eq0;
    let maxDdPct = 0;
    for (let i = 0; i < candles.length; i++) {
      const c = candles[i].close > 0 ? candles[i].close : firstClose;
      const val = eq0 * (c / firstClose);
      rawCurve.push(val);
      if (val > peak) peak = val;
      const dd = peak > 0 ? ((peak - val) / peak) * 100 : 0;
      if (dd > maxDdPct) maxDdPct = dd;
    }

    const lastClose = candles[candles.length - 1].close > 0 ? candles[candles.length - 1].close : firstClose;
    const buyHoldReturnPct = round2(((lastClose - firstClose) / firstClose) * 100);

    // Resample raw candle curve onto targetLen points aligned to strategy.equityCurve.
    const buyHoldCurve: number[] = [];
    for (let i = 0; i < targetLen; i++) {
      const t = (i / (targetLen - 1)) * (rawCurve.length - 1);
      const lo = Math.floor(t);
      const hi = Math.min(rawCurve.length - 1, Math.ceil(t));
      const frac = t - lo;
      const interp = rawCurve[lo] + (rawCurve[hi] - rawCurve[lo]) * frac;
      buyHoldCurve.push(round2(interp));
    }

    const alphaPct = round2(strategyReturnPct - buyHoldReturnPct);
    return {
      buyHoldCurve,
      buyHoldReturnPct,
      strategyReturnPct,
      alphaPct,
      buyHoldMaxDrawdownPct: round2(maxDdPct),
      outperforms: alphaPct >= 0,
      isExactCurve: true,
    };
  }

  const buyHoldReturnPct = round2(report.buyHoldReturnPct);
  const bhEnd = eq0 * (1 + buyHoldReturnPct / 100);
  const buyHoldCurve: number[] = Array.from({ length: targetLen }, (_, i) =>
    round2(eq0 + ((bhEnd - eq0) * i) / (targetLen - 1))
  );
  const alphaPct = round2(strategyReturnPct - buyHoldReturnPct);

  return {
    buyHoldCurve,
    buyHoldReturnPct,
    strategyReturnPct,
    alphaPct,
    buyHoldMaxDrawdownPct: round2(Math.max(0, -buyHoldReturnPct)),
    outperforms: alphaPct >= 0,
    isExactCurve: false,
  };
}
