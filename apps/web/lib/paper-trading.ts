export type PaperOrderSide = "buy" | "sell";
export type PaperOrderType = "market" | "limit" | "stop";
export type PaperOrderStatus = "pending" | "open" | "closed" | "cancelled";
export type SizingMode =
  | "units"
  | "cash_value"
  | "equity_pct"
  | "cash_at_risk"
  | "risk_pct"
  | "fixed_qty";

export type SizingValidationError =
  | "INVALID_ENTRY"
  | "SL_REQUIRED_FOR_RISK_SIZING"
  | "INVALID_AMOUNT";

export type PaperCloseReason = "sl" | "tp" | "liquidation" | "manual" | "reverse" | "cancel" | "insufficient_margin";

export interface PaperOrder {
  id: string;
  symbol: string;
  side: PaperOrderSide;
  orderType: PaperOrderType;
  qty: number;
  entryPrice: number;
  limitPrice?: number;
  sl?: number;
  initialSl?: number;
  tp?: number;
  trailingStop?: boolean;
  trailingDistance?: number;
  note?: string;
  setupTag?: string;
  mistakeTag?: string;
  leverage?: number;
  commissionPaid?: number;
  spreadBps?: number;
  slippageBps?: number;
  liquidationPrice?: number;
  closeReason?: PaperCloseReason;
  status: PaperOrderStatus;
  exitPrice?: number;
  realizedPnl?: number;
  rMultiple?: number;
  createdAt: number;
  closedAt?: number;
}

export interface PaperAccount {
  balance: number;
  initialBalance: number;
  spreadBps?: number;
  slippageBps?: number;
  commissionPct?: number;
  leverage?: number;
}

/** Apply half-spread + slippage bps against the trader on fill (buy higher, sell lower). */
export function applyPaperSpreadSlippage(
  price: number,
  side: PaperOrderSide,
  isEntry: boolean,
  spreadBps = 0,
  slippageBps = 0
): number {
  if (!Number.isFinite(price) || price <= 0) return price;
  const halfSpread = Math.max(0, spreadBps) / 20_000;
  const slip = Math.max(0, slippageBps) / 10_000;
  const totalImpact = halfSpread + slip;
  if (totalImpact <= 0) return price;
  const paysAsk = (side === "buy" && isEntry) || (side === "sell" && !isEntry);
  return paysAsk ? price * (1 + totalImpact) : Math.max(1e-9, price * (1 - totalImpact));
}

/** Compute required initial margin for a position under given leverage (1..20x). */
export function calcPaperMarginRequired(price: number, qty: number, leverage = 1): number {
  if (!Number.isFinite(price) || !Number.isFinite(qty) || price <= 0 || qty <= 0) return 0;
  const lev = Math.max(1, Math.min(20, Math.round(leverage)));
  return (price * qty) / lev;
}

/** Compute total initial margin locked by currently open paper orders. */
export function calcOpenMarginUsed(orders: PaperOrder[]): number {
  let sum = 0;
  for (const o of orders) {
    if (o.status !== "open") continue;
    sum += calcPaperMarginRequired(o.entryPrice, o.qty, o.leverage ?? 1);
  }
  return sum;
}

/** Compute estimated liquidation price for leveraged positions (90% initial margin loss threshold). */
export function calcPaperLiquidationPrice(
  entryPrice: number,
  side: PaperOrderSide,
  leverage = 1,
  maintenanceRatio = 0.9
): number | undefined {
  if (!Number.isFinite(entryPrice) || entryPrice <= 0) return undefined;
  const lev = Math.max(1, Math.min(20, Math.round(leverage)));
  if (lev <= 1) return undefined;
  const moveFraction = (1 / lev) * maintenanceRatio;
  return side === "buy"
    ? Math.max(1e-9, entryPrice * (1 - moveFraction))
    : entryPrice * (1 + moveFraction);
}

export interface OrderSizingPreview {
  qty: number;
  orderValue: number;
  requiredMargin: number;
  riskDollars: number;
  riskPct: number;
  expectedProfit: number;
  rr: number;
  valid: boolean;
  validationError?: SizingValidationError;
}

export function calcOrderSizing(params: {
  balance: number;
  equity?: number;
  entryPrice: number;
  sl?: number;
  tp?: number;
  side: PaperOrderSide;
  sizingMode: SizingMode;
  leverage?: number;
  riskPct?: number;
  fixedQty?: number;
  units?: number;
  cashValue?: number;
  equityPct?: number;
  cashAtRisk?: number;
}): OrderSizingPreview {
  const {
    balance,
    equity,
    entryPrice,
    sl,
    tp,
    side,
    sizingMode,
    leverage = 1,
    riskPct,
    fixedQty,
    units,
    cashValue,
    equityPct,
    cashAtRisk,
  } = params;

  const baseEquity =
    typeof equity === "number" && Number.isFinite(equity) && equity > 0
      ? equity
      : Math.max(0, Number.isFinite(balance) ? balance : 0);
  const lev = Math.max(1, Math.min(20, Math.round(Number.isFinite(leverage) ? leverage : 1)));

  if (!Number.isFinite(entryPrice) || entryPrice <= 0) {
    return {
      qty: 0,
      orderValue: 0,
      requiredMargin: 0,
      riskDollars: 0,
      riskPct: 0,
      expectedProfit: 0,
      rr: 0,
      valid: false,
      validationError: "INVALID_ENTRY",
    };
  }

  const hasValidSl =
    typeof sl === "number" &&
    Number.isFinite(sl) &&
    sl > 0 &&
    (side === "buy" ? sl < entryPrice : sl > entryPrice);
  const slDist = hasValidSl ? Math.abs(entryPrice - sl!) : 0;

  const hasValidTp =
    typeof tp === "number" &&
    Number.isFinite(tp) &&
    tp > 0 &&
    (side === "buy" ? tp > entryPrice : tp < entryPrice);
  const tpDist = hasValidTp ? Math.abs(tp! - entryPrice) : 0;

  let qty = 0;
  let valid = true;
  let validationError: SizingValidationError | undefined;

  if (sizingMode === "risk_pct") {
    const safePct = Math.max(0.05, Math.min(25, Number.isFinite(riskPct) ? riskPct! : 1));
    const desiredRisk = Math.max(1, balance * (safePct / 100));
    qty = slDist > 0 ? desiredRisk / slDist : desiredRisk / (entryPrice * 0.01);
    valid = qty > 0;
    if (!valid) validationError = "INVALID_AMOUNT";
  } else if (sizingMode === "units" || sizingMode === "fixed_qty") {
    const rawUnits = units !== undefined ? units : fixedQty;
    qty = Math.max(0, Number.isFinite(rawUnits) ? rawUnits! : 0);
    if (qty <= 0) {
      valid = false;
      validationError = "INVALID_AMOUNT";
    }
  } else if (sizingMode === "cash_value") {
    const notional = Math.max(0, Number.isFinite(cashValue) ? cashValue! : 0);
    if (notional <= 0) {
      qty = 0;
      valid = false;
      validationError = "INVALID_AMOUNT";
    } else {
      qty = notional / entryPrice;
    }
  } else if (sizingMode === "equity_pct") {
    const rawPct = Number.isFinite(equityPct) ? equityPct! : 0;
    const clampedPct = Math.max(0, Math.min(100, rawPct));
    if (clampedPct <= 0 || baseEquity <= 0) {
      qty = 0;
      valid = false;
      validationError = "INVALID_AMOUNT";
    } else {
      const margin = baseEquity * (clampedPct / 100);
      qty = (margin * lev) / entryPrice;
    }
  } else if (sizingMode === "cash_at_risk") {
    if (!hasValidSl || slDist <= 0) {
      qty = 0;
      valid = false;
      validationError = "SL_REQUIRED_FOR_RISK_SIZING";
    } else {
      const targetRisk = Number.isFinite(cashAtRisk) ? cashAtRisk! : 0;
      if (targetRisk <= 0) {
        qty = 0;
        valid = false;
        validationError = "INVALID_AMOUNT";
      } else {
        qty = targetRisk / slDist;
      }
    }
  }

  const orderValue = qty * entryPrice;
  const requiredMargin = calcPaperMarginRequired(entryPrice, qty, lev);
  const riskDollars = hasValidSl ? qty * slDist : 0;
  const effectiveRiskPct = baseEquity > 0 && riskDollars > 0 ? (riskDollars / baseEquity) * 100 : 0;
  const expectedProfit = hasValidTp ? qty * tpDist : 0;
  const rr = hasValidSl && hasValidTp ? tpDist / slDist : 0;

  return {
    qty,
    orderValue,
    requiredMargin,
    riskDollars,
    riskPct: effectiveRiskPct,
    expectedProfit,
    rr,
    valid,
    ...(validationError ? { validationError } : {}),
  };
}

export function calcUnrealizedPnl(order: PaperOrder, currentPrice?: number): number {
  if (order.status !== "open" || !currentPrice || !Number.isFinite(currentPrice)) return 0;
  const diff = order.side === "buy" ? currentPrice - order.entryPrice : order.entryPrice - currentPrice;
  return diff * order.qty;
}

export interface PaperStats {
  totalTrades: number;
  wins: number;
  losses: number;
  winRate: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number;
  netPnl: number;
  avgR: number;
  maxDrawdownPct: number;
  bestTradePnl: number;
  worstTradePnl: number;
  equityCurve: number[];
  hourlyPnl: Array<{ hour: number; pnl: number; count: number }>;
  perSymbolPnl: Array<{ symbol: string; trades: number; wins: number; netPnl: number }>;
  coachNotesAr: string[];
  coachNotesEn: string[];
}

export function calcPaperStats(orders: PaperOrder[], initialBalance: number): PaperStats {
  const closed = orders
    .filter((o) => o.status === "closed" && typeof o.realizedPnl === "number")
    .sort((a, b) => (a.closedAt ?? a.createdAt) - (b.closedAt ?? b.createdAt));

  let wins = 0;
  let losses = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let rSum = 0;
  let rCount = 0;
  let equity = initialBalance;
  let peak = initialBalance;
  let maxDd = 0;
  let best = 0;
  let worst = 0;
  const equityCurve: number[] = [initialBalance];
  const hourly = Array.from({ length: 24 }, (_, hour) => ({ hour, pnl: 0, count: 0 }));
  const bySymbol: Record<string, { symbol: string; trades: number; wins: number; netPnl: number }> = {};

  let consecLosses = 0;
  let lossesAfterTwoLosses = 0;
  let totalAfterTwoLosses = 0;
  let earlyWinCount = 0;

  for (const t of closed) {
    const pnl = t.realizedPnl ?? 0;
    const symKey = t.symbol || "UNKNOWN";
    if (!bySymbol[symKey]) {
      bySymbol[symKey] = { symbol: symKey, trades: 0, wins: 0, netPnl: 0 };
    }
    bySymbol[symKey].trades += 1;
    if (pnl > 0) bySymbol[symKey].wins += 1;
    bySymbol[symKey].netPnl += pnl;
    if (pnl > 0) {
      wins += 1;
      grossProfit += pnl;
      if (typeof t.rMultiple === "number" && t.rMultiple < 0.8 && t.tp) earlyWinCount += 1;
    } else if (pnl < 0) {
      losses += 1;
      grossLoss += Math.abs(pnl);
    }
    if (consecLosses >= 2) {
      totalAfterTwoLosses += 1;
      if (pnl < 0) lossesAfterTwoLosses += 1;
    }
    consecLosses = pnl < 0 ? consecLosses + 1 : 0;

    if (typeof t.rMultiple === "number" && Number.isFinite(t.rMultiple)) {
      rSum += t.rMultiple;
      rCount += 1;
    }
    equity += pnl;
    if (equity > peak) peak = equity;
    const dd = peak > 0 ? ((peak - equity) / peak) * 100 : 0;
    if (dd > maxDd) maxDd = dd;
    if (pnl > best) best = pnl;
    if (pnl < worst) worst = pnl;
    equityCurve.push(Number(equity.toFixed(2)));

    const hr = new Date(t.createdAt).getUTCHours();
    if (hourly[hr]) {
      hourly[hr].pnl += pnl;
      hourly[hr].count += 1;
    }
  }

  const totalTrades = closed.length;
  const winRate = totalTrades > 0 ? (wins / totalTrades) * 100 : 0;
  const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit > 0 ? 99 : 0;
  const avgR = rCount > 0 ? rSum / rCount : 0;
  const netPnl = equity - initialBalance;

  const coachNotesAr: string[] = [];
  const coachNotesEn: string[] = [];
  if (totalTrades >= 3 && wins > 0 && earlyWinCount / wins > 0.45) {
    coachNotesAr.push("ملاحظة المدرب: تغلق أكثر من 45% من صفقاتك الرابحة قبل وصولها إلى 0.8R — جرّب ترك الهدف يتحقق.");
    coachNotesEn.push("Coach insight: Over 45% of winners are closed before 0.8R — let targets breathe.");
  }
  if (totalAfterTwoLosses >= 2 && lossesAfterTwoLosses / totalAfterTwoLosses >= 0.6) {
    coachNotesAr.push("ملاحظة المدرب: يرتفع معدل الخسارة بعد خسارتين متتاليتين — خذ استراحة قصيرة لتفادي التداول الانتقامي.");
    coachNotesEn.push("Coach insight: Win rate drops sharply after two consecutive losses — consider a cool-down rule.");
  }
  if (totalTrades >= 3 && avgR > 1.2 && profitFactor >= 1.5) {
    coachNotesAr.push("أداء منضبط: متوسط العائد إلى المخاطرة ومعامل الربح ضمن المنطقة الاحترافية.");
    coachNotesEn.push("Disciplined execution: Average R and Profit Factor are in healthy institutional territory.");
  }
  if (coachNotesAr.length === 0) {
    coachNotesAr.push(
      totalTrades < 3
        ? "نفّذ 3 صفقات مغلقة على الأقل لتفعيل تحليلات المدرب التلقائي ومحاكاة مونت كارلو."
        : "استمر في توثيق سبب دخول كل صفقة لمراقبة تحسن الانضباط السلوكي."
    );
    coachNotesEn.push(
      totalTrades < 3
        ? "Complete at least 3 closed trades to unlock Automatic Coach & Monte Carlo insights."
        : "Keep logging your entry thesis per trade to track execution consistency."
    );
  }

  return {
    totalTrades,
    wins,
    losses,
    winRate,
    grossProfit,
    grossLoss,
    profitFactor,
    netPnl,
    avgR,
    maxDrawdownPct: maxDd,
    bestTradePnl: best,
    worstTradePnl: worst,
    equityCurve,
    hourlyPnl: hourly,
    perSymbolPnl: Object.values(bySymbol).sort((a, b) => Math.abs(b.netPnl) - Math.abs(a.netPnl)),
    coachNotesAr,
    coachNotesEn,
  };
}

export interface MonteCarloOptions {
  seed?: number;
  targetPct?: number;
  maxDdPct?: number;
  dailyDdPct?: number;
  trailingDd?: boolean;
  lockTrailingAtInitial?: boolean;
  tradesPerDayEstimate?: number;
  minTradingDays?: number;
  minTradesRequired?: number;
}

export interface MonteCarloSummary {
  runs: number;
  tradesPerRun: number;
  medianEquity: number;
  p5Equity: number;
  p95Equity: number;
  worstDrawdownP95: number;
  ruinOrLossOddsPct: number;
  samplePaths: number[][];
  passRatePct?: number;
  ruinRatePct?: number;
  p5Curve?: number[];
  p50Curve?: number[];
  p95Curve?: number[];
  insufficientData?: boolean;
}

function mulberry32Mc(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function runMonteCarlo(
  closedOrders: PaperOrder[],
  initialBalance: number,
  riskFraction = 0.01,
  runs = 1000,
  options?: MonteCarloOptions
): MonteCarloSummary {
  const rs = closedOrders
    .filter((o) => o.status === "closed")
    .map((o) => {
      if (typeof o.rMultiple === "number" && Number.isFinite(o.rMultiple)) return o.rMultiple;
      const baseRisk = Math.max(1, initialBalance * riskFraction);
      return (o.realizedPnl ?? 0) / baseRisk;
    });

  const enforceMinTrades =
    typeof options?.minTradesRequired === "number" && options.minTradesRequired > 0
      ? options.minTradesRequired
      : 0;

  if (rs.length === 0 || (enforceMinTrades > 0 && rs.length < enforceMinTrades)) {
    return {
      runs: 0,
      tradesPerRun: 0,
      medianEquity: initialBalance,
      p5Equity: initialBalance,
      p95Equity: initialBalance,
      worstDrawdownP95: 0,
      ruinOrLossOddsPct: 0,
      samplePaths: [[initialBalance]],
      passRatePct: 0,
      ruinRatePct: 0,
      p5Curve: [],
      p50Curve: [],
      p95Curve: [],
      insufficientData: true,
    };
  }

  const nTrades = Math.max(20, Math.min(100, rs.length * 2));
  const finals: number[] = [];
  const dds: number[] = [];
  const samplePaths: number[][] = [];
  const stepCols: Float64Array[] | null = options
    ? Array.from({ length: nTrades + 1 }, () => new Float64Array(runs))
    : null;

  let seed = 1337;
  const rand =
    typeof options?.seed === "number" && Number.isFinite(options.seed)
      ? mulberry32Mc(Math.floor(options.seed))
      : () => {
          seed = (seed * 1664525 + 1013904223) >>> 0;
          return seed / 4294967296;
        };

  const hasPropRules =
    typeof options?.targetPct === "number" ||
    typeof options?.maxDdPct === "number" ||
    typeof options?.dailyDdPct === "number";
  const targetLevel =
    typeof options?.targetPct === "number" && options.targetPct > 0
      ? initialBalance * (1 + options.targetPct / 100)
      : Infinity;
  const dailyDdPct = typeof options?.dailyDdPct === "number" ? options.dailyDdPct : 0;
  const maxDdPct = typeof options?.maxDdPct === "number" ? options.maxDdPct : 0;
  const trailingDd = Boolean(options?.trailingDd);
  const lockTrailingAtInitial = options?.lockTrailingAtInitial ?? true;
  const tradesPerDay = Math.max(1, Math.round(options?.tradesPerDayEstimate ?? 2));
  const minTradingDays = Math.max(0, Math.floor(options?.minTradingDays ?? 0));

  let lossRuns = 0;
  let passedRuns = 0;
  let ruinedRuns = 0;

  for (let r = 0; r < runs; r++) {
    let eq = initialBalance;
    let peak = initialBalance;
    let dayStart = initialBalance;
    let dailyFloor = dailyDdPct > 0 ? dayStart * (1 - dailyDdPct / 100) : -Infinity;
    let maxFloor = maxDdPct > 0 ? initialBalance * (1 - maxDdPct / 100) : -Infinity;
    let maxDd = 0;
    let outcome: "active" | "passed" | "ruined" = "active";
    const path = r < 12 ? [eq] : null;
    if (stepCols) stepCols[0][r] = eq;

    for (let t = 0; t < nTrades; t++) {
      if (hasPropRules && outcome !== "active") {
        if (path) path.push(Number(eq.toFixed(2)));
        if (stepCols) stepCols[t + 1][r] = eq;
        continue;
      }
      if (hasPropRules && t % tradesPerDay === 0) {
        dayStart = eq;
        dailyFloor = dailyDdPct > 0 ? dayStart * (1 - dailyDdPct / 100) : -Infinity;
      }

      const sampleR = rs[Math.floor(rand() * rs.length)];
      eq = Math.max(0, eq + eq * riskFraction * sampleR);
      if (eq > peak) {
        peak = eq;
        if (trailingDd && maxDdPct > 0) {
          const rawFloor = peak * (1 - maxDdPct / 100);
          maxFloor = lockTrailingAtInitial ? Math.min(initialBalance, rawFloor) : rawFloor;
        }
      }
      const dd = peak > 0 ? ((peak - eq) / peak) * 100 : 0;
      if (dd > maxDd) maxDd = dd;

      if (hasPropRules) {
        const simDay = Math.floor(t / tradesPerDay) + 1;
        if ((dailyDdPct > 0 && eq <= dailyFloor) || (maxDdPct > 0 && eq <= maxFloor)) {
          outcome = "ruined";
          ruinedRuns += 1;
        } else if (eq >= targetLevel && simDay >= minTradingDays) {
          outcome = "passed";
          passedRuns += 1;
        }
      }

      if (path) path.push(Number(eq.toFixed(2)));
      if (stepCols) stepCols[t + 1][r] = eq;
    }
    finals.push(eq);
    dds.push(maxDd);
    if (eq < initialBalance) lossRuns += 1;
    if (path) samplePaths.push(path);
  }

  finals.sort((a, b) => a - b);
  dds.sort((a, b) => a - b);

  const summary: MonteCarloSummary = {
    runs,
    tradesPerRun: nTrades,
    medianEquity: finals[Math.floor(finals.length * 0.5)] ?? initialBalance,
    p5Equity: finals[Math.floor(finals.length * 0.05)] ?? initialBalance,
    p95Equity: finals[Math.floor(finals.length * 0.95)] ?? initialBalance,
    worstDrawdownP95: dds[Math.floor(dds.length * 0.95)] ?? 0,
    ruinOrLossOddsPct: (lossRuns / runs) * 100,
    samplePaths,
    insufficientData: rs.length < 5,
  };

  if (stepCols) {
    summary.p5Curve = stepCols.map((col) => {
      col.sort();
      return Number((col[Math.floor((col.length - 1) * 0.05)] ?? initialBalance).toFixed(2));
    });
    summary.p50Curve = stepCols.map((col) =>
      Number((col[Math.floor((col.length - 1) * 0.5)] ?? initialBalance).toFixed(2))
    );
    summary.p95Curve = stepCols.map((col) =>
      Number((col[Math.floor((col.length - 1) * 0.95)] ?? initialBalance).toFixed(2))
    );
  }

  if (hasPropRules) {
    summary.passRatePct = Number(((passedRuns / runs) * 100).toFixed(2));
    summary.ruinRatePct = Number(((ruinedRuns / runs) * 100).toFixed(2));
  }

  return summary;
}

export interface WhatIfCell {
  slMult: number;
  tpMult: number;
  netPnl: number;
}

export function runWhatIfGrid(closedOrders: PaperOrder[]): WhatIfCell[] {
  const closed = closedOrders.filter((o) => o.status === "closed" && typeof o.realizedPnl === "number");
  const slMults = [0.75, 1.0, 1.25];
  const tpMults = [1.0, 1.5, 2.0, 3.0, 4.0, 5.0];
  const cells: WhatIfCell[] = [];
  for (const slMult of slMults) {
    for (const tpMult of tpMults) {
      let total = 0;
      for (const o of closed) {
        const pnl = o.realizedPnl ?? 0;
        if (pnl >= 0) {
          total += pnl * tpMult;
        } else {
          total += pnl * slMult;
        }
      }
      cells.push({ slMult, tpMult, netPnl: Number(total.toFixed(2)) });
    }
  }
  return cells;
}

export interface MacroChartEvent {
  id: string;
  code: string;
  titleAr: string;
  titleEn: string;
  country: "USD" | "EUR" | "EGP";
  impact: "high" | "medium";
  timestamp: number;
  forecast?: string;
  previous?: string;
}

/** Generate anchored historical + upcoming macro releases alignable onto live candle bars. */
export function buildTimelineMacroEvents(minTs: number, maxTs: number): MacroChartEvent[] {
  if (!Number.isFinite(minTs) || !Number.isFinite(maxTs) || maxTs <= minTs) return [];
  const span = maxTs - minTs;
  const templates: Array<Omit<MacroChartEvent, "id" | "timestamp"> & { frac: number }> = [
    { frac: 0.25, code: "CPI", titleAr: "مؤشر أسعار المستهلك الأمريكي", titleEn: "US CPI Inflation (YoY)", country: "USD", impact: "high", forecast: "2.9%", previous: "3.0%" },
    { frac: 0.48, code: "FOMC", titleAr: "قرار الفائدة الأمريكي", titleEn: "FOMC Rate Decision", country: "USD", impact: "high", forecast: "4.50%", previous: "4.50%" },
    { frac: 0.68, code: "NFP", titleAr: "الوظائف الحكومية الأمريكية", titleEn: "US Non-Farm Payrolls", country: "USD", impact: "high", forecast: "185K", previous: "212K" },
    { frac: 0.85, code: "ECB", titleAr: "قرار الفائدة الأوروبي", titleEn: "ECB Policy Rate Decision", country: "EUR", impact: "medium", forecast: "3.15%", previous: "3.25%" },
    { frac: 0.96, code: "CPI", titleAr: "بيانات التضخم الأمريكية", titleEn: "Upcoming US CPI Release", country: "USD", impact: "high", forecast: "2.8%", previous: "2.9%" },
  ];
  return templates.map((t, idx) => ({
    id: `macro-${idx}`,
    code: t.code,
    titleAr: t.titleAr,
    titleEn: t.titleEn,
    country: t.country,
    impact: t.impact,
    timestamp: Math.round(minTs + span * t.frac),
    forecast: t.forecast,
    previous: t.previous,
  }));
}
