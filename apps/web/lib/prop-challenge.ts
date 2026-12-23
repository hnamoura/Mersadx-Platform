export type PropPresetId = "two_step_p1" | "two_step_p2" | "one_step_trailing" | "custom";
export type DrawdownMode = "static" | "trailing";

export const MIN_MC_TRADES = 5;

export interface PropChallengeRules {
  presetId: PropPresetId;
  labelAr: string;
  labelEn: string;
  initialBalance: number; // e.g. 100_000
  profitTargetPct: number; // e.g. 8 (Phase 1) or 5 (Phase 2) or 10 (1-Step)
  dailyDdLimitPct: number; // e.g. 5 or 4 (resets at 00:00 UTC)
  maxDdLimitPct: number; // e.g. 10 (static) or 6 (trailing)
  drawdownMode: DrawdownMode; // "static" | "trailing"
  lockTrailingAtInitial: boolean; // lock trailing floor at initialBalance once profit >= maxDdLimitPct
  minTradingDays: number; // distinct UTC days with >= 1 trade
  tradesPerDayEstimate?: number; // used in Monte Carlo to group resampled trades into UTC days (default 2)
}

export const PROP_CHALLENGE_PRESETS: Record<Exclude<PropPresetId, "custom">, PropChallengeRules> = {
  two_step_p1: {
    presetId: "two_step_p1",
    labelAr: "مرحلتين — المرحلة 1 (8% / يومي 5% / ثابت 10%)",
    labelEn: "2-Step Standard — Phase 1 (8% Target · 5% Daily · 10% Static)",
    initialBalance: 100_000,
    profitTargetPct: 8,
    dailyDdLimitPct: 5,
    maxDdLimitPct: 10,
    drawdownMode: "static",
    lockTrailingAtInitial: true,
    minTradingDays: 4,
    tradesPerDayEstimate: 2,
  },
  two_step_p2: {
    presetId: "two_step_p2",
    labelAr: "مرحلتين — المرحلة 2 (5% / يومي 5% / ثابت 10%)",
    labelEn: "2-Step Standard — Phase 2 (5% Target · 5% Daily · 10% Static)",
    initialBalance: 100_000,
    profitTargetPct: 5,
    dailyDdLimitPct: 5,
    maxDdLimitPct: 10,
    drawdownMode: "static",
    lockTrailingAtInitial: true,
    minTradingDays: 4,
    tradesPerDayEstimate: 2,
  },
  one_step_trailing: {
    presetId: "one_step_trailing",
    labelAr: "مرحلة واحدة متحرك (10% / يومي 4% / متحرك 6%)",
    labelEn: "1-Step Trailing (10% Target · 4% Daily · 6% Trailing)",
    initialBalance: 100_000,
    profitTargetPct: 10,
    dailyDdLimitPct: 4,
    maxDdLimitPct: 6,
    drawdownMode: "trailing",
    lockTrailingAtInitial: true,
    minTradingDays: 3,
    tradesPerDayEstimate: 2,
  },
};

export type PropChallengeStatus =
  | "active"
  | "target_reached_waiting_days"
  | "passed"
  | "breached_daily_dd"
  | "breached_max_dd";

export interface PropChallengeLiveState {
  rules: PropChallengeRules;
  status: PropChallengeStatus;
  balance: number;
  equity: number;
  highWaterMark: number;
  currentUtcDay: string; // "YYYY-MM-DD"
  dayStartBaseline: number; // max(balance, equity) at 00:00 UTC rollover
  dailyLossFloor: number;
  maxDrawdownFloor: number;
  profitTargetLevel: number;
  dailyDdUsedPct: number; // 0..100+
  maxDdUsedPct: number; // 0..100+
  profitProgressPct: number; // 0..100+
  tradingDaysUtc: string[]; // sorted unique YYYY-MM-DD days with >= 1 trade
  breachReason?: string;
}

export interface PropChallengeBarInput {
  timestampMs: number;
  equity: number;
  balance?: number;
  intradayMinEquity?: number;
  hasTrade?: boolean;
}

export interface PropMonteCarloInput {
  tradeReturnsPct: number[];
  rules: PropChallengeRules;
  runs?: number; // default 1000 (clamped 100..5000)
  maxTradesPerRun?: number; // default 80 (clamped 20..200)
  seed?: number; // default 42 (Mulberry32 deterministic seed)
  minTradesRequired?: number; // default 5 — zero fake trades below threshold
}

export interface PropMonteCarloResult {
  insufficientData: boolean;
  minTradesRequired: number;
  observedTrades: number;
  seed: number;
  runs: number;
  tradesPerRun: number;
  passRatePct: number;
  ruinRatePct: number;
  dailyBreachRatePct: number;
  maxDdBreachRatePct: number;
  timeoutRatePct: number;
  medianFinalEquity: number;
  p5FinalEquity: number;
  p95FinalEquity: number;
  worstDrawdownP95Pct: number;
  medianTradesToPass: number | null;
  p5Curve: number[];
  p50Curve: number[];
  p95Curve: number[];
}

function round2(n: number): number {
  return Number.isFinite(n) ? Number(n.toFixed(2)) : 0;
}

export function utcDayKey(timestampMs: number): string {
  const safeMs = Number.isFinite(timestampMs) && timestampMs > 0 ? timestampMs : 0;
  return new Date(safeMs).toISOString().slice(0, 10);
}

/** Deterministic Mulberry32 PRNG (returns uniform [0, 1)). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeMaxDrawdownFloor(
  rules: PropChallengeRules,
  highWaterMark: number
): number {
  if (rules.drawdownMode === "trailing") {
    const rawFloor = highWaterMark * (1 - rules.maxDdLimitPct / 100);
    return round2(
      rules.lockTrailingAtInitial ? Math.min(rules.initialBalance, rawFloor) : rawFloor
    );
  }
  return round2(rules.initialBalance * (1 - rules.maxDdLimitPct / 100));
}

function computeDailyLossFloor(
  rules: PropChallengeRules,
  dayStartBaseline: number
): number {
  if (rules.dailyDdLimitPct <= 0) return 0;
  return round2(dayStartBaseline * (1 - rules.dailyDdLimitPct / 100));
}

function withDerivedMetrics(state: PropChallengeLiveState): PropChallengeLiveState {
  const { rules } = state;
  const profitTargetLevel = round2(rules.initialBalance * (1 + rules.profitTargetPct / 100));
  const dailyLossFloor = computeDailyLossFloor(rules, state.dayStartBaseline);
  const maxDrawdownFloor = computeMaxDrawdownFloor(rules, state.highWaterMark);

  const dailyAllowed = Math.max(1e-6, state.dayStartBaseline - dailyLossFloor);
  const dailyLossNow = Math.max(0, state.dayStartBaseline - state.equity);
  const dailyDdUsedPct =
    rules.dailyDdLimitPct > 0 ? round2((dailyLossNow / dailyAllowed) * 100) : 0;

  const ddRef =
    rules.drawdownMode === "trailing" ? state.highWaterMark : rules.initialBalance;
  const maxAllowed = Math.max(1e-6, ddRef - maxDrawdownFloor);
  const maxLossNow = Math.max(0, ddRef - state.equity);
  const maxDdUsedPct =
    rules.maxDdLimitPct > 0 ? round2((maxLossNow / maxAllowed) * 100) : 0;

  const profitTargetDollar = Math.max(1e-6, profitTargetLevel - rules.initialBalance);
  const profitProgressPct = round2(
    Math.max(0, ((state.equity - rules.initialBalance) / profitTargetDollar) * 100)
  );

  return {
    ...state,
    dailyLossFloor,
    maxDrawdownFloor,
    profitTargetLevel,
    dailyDdUsedPct,
    maxDdUsedPct,
    profitProgressPct,
  };
}

export function createPropChallengeState(
  rules: PropChallengeRules,
  startTimestampMs = Date.UTC(2026, 0, 1)
): PropChallengeLiveState {
  const initBal = Math.max(1, rules.initialBalance);
  const base: PropChallengeLiveState = {
    rules,
    status: "active",
    balance: round2(initBal),
    equity: round2(initBal),
    highWaterMark: round2(initBal),
    currentUtcDay: utcDayKey(startTimestampMs),
    dayStartBaseline: round2(initBal),
    dailyLossFloor: computeDailyLossFloor(rules, initBal),
    maxDrawdownFloor: computeMaxDrawdownFloor(rules, initBal),
    profitTargetLevel: round2(initBal * (1 + rules.profitTargetPct / 100)),
    dailyDdUsedPct: 0,
    maxDdUsedPct: 0,
    profitProgressPct: 0,
    tradingDaysUtc: [],
  };
  return withDerivedMetrics(base);
}

export function evaluatePropRules(
  state: PropChallengeLiveState,
  intradayMinEquity?: number
): PropChallengeLiveState {
  const derived = withDerivedMetrics(state);
  if (
    derived.status === "passed" ||
    derived.status === "breached_daily_dd" ||
    derived.status === "breached_max_dd"
  ) {
    return derived;
  }

  const checkEq =
    typeof intradayMinEquity === "number" && Number.isFinite(intradayMinEquity)
      ? Math.min(derived.equity, intradayMinEquity)
      : derived.equity;

  if (derived.rules.dailyDdLimitPct > 0 && checkEq <= derived.dailyLossFloor) {
    return {
      ...derived,
      status: "breached_daily_dd",
      breachReason: `Daily UTC drawdown limit (${derived.rules.dailyDdLimitPct}%) breached at ${round2(checkEq)} <= ${derived.dailyLossFloor}`,
    };
  }

  if (derived.rules.maxDdLimitPct > 0 && checkEq <= derived.maxDrawdownFloor) {
    return {
      ...derived,
      status: "breached_max_dd",
      breachReason: `${derived.rules.drawdownMode === "trailing" ? "Trailing" : "Static"} max drawdown limit (${derived.rules.maxDdLimitPct}%) breached at ${round2(checkEq)} <= ${derived.maxDrawdownFloor}`,
    };
  }

  if (derived.equity >= derived.profitTargetLevel) {
    if (derived.tradingDaysUtc.length >= derived.rules.minTradingDays) {
      return {
        ...derived,
        status: "passed",
        breachReason: undefined,
      };
    }
    return {
      ...derived,
      status: "target_reached_waiting_days",
      breachReason: undefined,
    };
  }

  return {
    ...derived,
    status: "active",
    breachReason: undefined,
  };
}

export function stepPropChallengeBar(
  state: PropChallengeLiveState,
  input: PropChallengeBarInput
): PropChallengeLiveState {
  if (
    state.status === "passed" ||
    state.status === "breached_daily_dd" ||
    state.status === "breached_max_dd"
  ) {
    return state;
  }

  const barDay = utcDayKey(input.timestampMs);
  let dayStartBaseline = state.dayStartBaseline;
  let currentUtcDay = state.currentUtcDay;

  // At 00:00 UTC rollover, reset daily loss baseline to higher of prior balance or equity.
  if (barDay !== state.currentUtcDay) {
    currentUtcDay = barDay;
    dayStartBaseline = round2(Math.max(state.balance, state.equity));
  }

  const nextBalance =
    typeof input.balance === "number" && Number.isFinite(input.balance)
      ? round2(input.balance)
      : state.balance;
  const nextEquity = round2(input.equity);
  const highWaterMark = round2(Math.max(state.highWaterMark, nextEquity));

  let tradingDaysUtc = state.tradingDaysUtc;
  if (input.hasTrade && !tradingDaysUtc.includes(barDay)) {
    tradingDaysUtc = [...tradingDaysUtc, barDay].sort();
  }

  const updated: PropChallengeLiveState = {
    ...state,
    balance: nextBalance,
    equity: nextEquity,
    highWaterMark,
    currentUtcDay,
    dayStartBaseline,
    tradingDaysUtc,
  };

  return evaluatePropRules(updated, input.intradayMinEquity);
}

function percentileSorted(sorted: ArrayLike<number>, p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.max(
    0,
    Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * p))
  );
  return sorted[idx];
}

export function runPropMonteCarlo(input: PropMonteCarloInput): PropMonteCarloResult {
  const cleanReturns = input.tradeReturnsPct.filter((v) => Number.isFinite(v));
  const minTradesRequired = Math.max(1, input.minTradesRequired ?? MIN_MC_TRADES);
  const seed = Number.isFinite(input.seed) ? Math.floor(input.seed as number) : 42;
  const runs = Math.max(100, Math.min(5000, Math.floor(input.runs ?? 1000)));
  const tradesPerRun = Math.max(20, Math.min(200, Math.floor(input.maxTradesPerRun ?? 80)));

  // Zero fake trades guard: never synthesize placeholder trades below threshold.
  if (cleanReturns.length < minTradesRequired) {
    return {
      insufficientData: true,
      minTradesRequired,
      observedTrades: cleanReturns.length,
      seed,
      runs: 0,
      tradesPerRun,
      passRatePct: 0,
      ruinRatePct: 0,
      dailyBreachRatePct: 0,
      maxDdBreachRatePct: 0,
      timeoutRatePct: 0,
      medianFinalEquity: input.rules.initialBalance,
      p5FinalEquity: input.rules.initialBalance,
      p95FinalEquity: input.rules.initialBalance,
      worstDrawdownP95Pct: 0,
      medianTradesToPass: null,
      p5Curve: [],
      p50Curve: [],
      p95Curve: [],
    };
  }

  const rand = mulberry32(seed);
  const { rules } = input;
  const initBal = Math.max(1, rules.initialBalance);
  const targetLevel = initBal * (1 + rules.profitTargetPct / 100);
  const tradesPerDay = Math.max(1, Math.round(rules.tradesPerDayEstimate ?? 2));
  const minTradingDays = Math.max(0, Math.floor(rules.minTradingDays));

  // Column buffers for computing exact p5/p50/p95 curves at every trade step.
  const stepValues: Float64Array[] = Array.from(
    { length: tradesPerRun + 1 },
    () => new Float64Array(runs)
  );
  const finalEquities = new Float64Array(runs);
  const maxDrawdowns = new Float64Array(runs);
  const tradesToPass: number[] = [];

  let passedCount = 0;
  let dailyBreachCount = 0;
  let maxDdBreachCount = 0;
  let timeoutCount = 0;

  for (let r = 0; r < runs; r++) {
    let eq = initBal;
    let hwm = initBal;
    let dayStart = initBal;
    let dailyFloor = rules.dailyDdLimitPct > 0 ? dayStart * (1 - rules.dailyDdLimitPct / 100) : -Infinity;
    let maxFloor = computeMaxDrawdownFloor(rules, hwm);
    let maxDdPct = 0;
    let outcome: "active" | "passed" | "daily" | "max" = "active";

    stepValues[0][r] = initBal;

    for (let step = 1; step <= tradesPerRun; step++) {
      if (outcome !== "active") {
        stepValues[step][r] = eq;
        continue;
      }

      const tradeIdx = step - 1;
      if (tradeIdx % tradesPerDay === 0) {
        dayStart = eq;
        dailyFloor =
          rules.dailyDdLimitPct > 0
            ? dayStart * (1 - rules.dailyDdLimitPct / 100)
            : -Infinity;
      }

      const sampledRetPct = cleanReturns[Math.floor(rand() * cleanReturns.length)];
      eq = Math.max(0, eq * (1 + sampledRetPct / 100));

      if (eq > hwm) {
        hwm = eq;
        if (rules.drawdownMode === "trailing") {
          maxFloor = computeMaxDrawdownFloor(rules, hwm);
        }
      }

      const ddPct = hwm > 0 ? ((hwm - eq) / hwm) * 100 : 0;
      if (ddPct > maxDdPct) maxDdPct = ddPct;

      const simulatedDays = Math.floor(tradeIdx / tradesPerDay) + 1;

      if (rules.dailyDdLimitPct > 0 && eq <= dailyFloor) {
        outcome = "daily";
        dailyBreachCount += 1;
      } else if (rules.maxDdLimitPct > 0 && eq <= maxFloor) {
        outcome = "max";
        maxDdBreachCount += 1;
      } else if (eq >= targetLevel && simulatedDays >= minTradingDays) {
        outcome = "passed";
        passedCount += 1;
        tradesToPass.push(step);
      }

      stepValues[step][r] = eq;
    }

    if (outcome === "active") timeoutCount += 1;
    finalEquities[r] = eq;
    maxDrawdowns[r] = maxDdPct;
  }

  const p5Curve: number[] = [];
  const p50Curve: number[] = [];
  const p95Curve: number[] = [];
  for (let s = 0; s <= tradesPerRun; s++) {
    const col = stepValues[s];
    col.sort();
    p5Curve.push(round2(percentileSorted(col, 0.05)));
    p50Curve.push(round2(percentileSorted(col, 0.5)));
    p95Curve.push(round2(percentileSorted(col, 0.95)));
  }

  finalEquities.sort();
  maxDrawdowns.sort();
  tradesToPass.sort((a, b) => a - b);

  const ruinCount = dailyBreachCount + maxDdBreachCount;

  return {
    insufficientData: false,
    minTradesRequired,
    observedTrades: cleanReturns.length,
    seed,
    runs,
    tradesPerRun,
    passRatePct: round2((passedCount / runs) * 100),
    ruinRatePct: round2((ruinCount / runs) * 100),
    dailyBreachRatePct: round2((dailyBreachCount / runs) * 100),
    maxDdBreachRatePct: round2((maxDdBreachCount / runs) * 100),
    timeoutRatePct: round2((timeoutCount / runs) * 100),
    medianFinalEquity: round2(percentileSorted(finalEquities, 0.5)),
    p5FinalEquity: round2(percentileSorted(finalEquities, 0.05)),
    p95FinalEquity: round2(percentileSorted(finalEquities, 0.95)),
    worstDrawdownP95Pct: round2(percentileSorted(maxDrawdowns, 0.95)),
    medianTradesToPass:
      tradesToPass.length > 0 ? tradesToPass[Math.floor(tradesToPass.length / 2)] : null,
    p5Curve,
    p50Curve,
    p95Curve,
  };
}

/** Optional async wrapper yielding to the browser between chunks for large run counts. */
export async function runPropMonteCarloAsync(
  input: PropMonteCarloInput
): Promise<PropMonteCarloResult> {
  return new Promise((resolve) => {
    setTimeout(() => {
      resolve(runPropMonteCarlo(input));
    }, 0);
  });
}
