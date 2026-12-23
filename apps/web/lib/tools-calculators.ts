import {
  calcOrderSizing,
  calcPaperMarginRequired,
  type PaperOrderSide,
} from "@/lib/paper-trading";
import {
  computePivotLevels,
  type PivotLevels,
  type PivotType,
} from "@/lib/quant-indicators";

export interface PositionSizeInput {
  balance: number;
  riskPct: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit?: number;
  side: PaperOrderSide;
  leverage?: number;
}

export interface PositionSizeResult {
  valid: boolean;
  qty: number;
  orderValue: number;
  riskDollars: number;
  riskPct: number;
  requiredMargin: number;
  expectedProfit: number;
  rr: number;
}

export function calculatePositionSize(input: PositionSizeInput): PositionSizeResult {
  const { balance, riskPct, entryPrice, stopLoss, takeProfit, side, leverage = 1 } = input;
  const hasValidBalance = Number.isFinite(balance) && balance > 0;
  const hasValidEntry = Number.isFinite(entryPrice) && entryPrice > 0;
  const hasValidSl =
    Number.isFinite(stopLoss) &&
    stopLoss > 0 &&
    (side === "buy" ? stopLoss < entryPrice : stopLoss > entryPrice);

  if (!hasValidBalance || !hasValidEntry || !hasValidSl) {
    return {
      valid: false,
      qty: 0,
      orderValue: 0,
      riskDollars: 0,
      riskPct: 0,
      requiredMargin: 0,
      expectedProfit: 0,
      rr: 0,
    };
  }

  const preview = calcOrderSizing({
    balance,
    entryPrice,
    sl: stopLoss,
    tp: takeProfit && Number.isFinite(takeProfit) && takeProfit > 0 ? takeProfit : undefined,
    side,
    sizingMode: "risk_pct",
    riskPct,
    fixedQty: 0,
  });

  const requiredMargin = calcPaperMarginRequired(entryPrice, preview.qty, leverage);

  return {
    valid: preview.qty > 0,
    qty: preview.qty,
    orderValue: preview.orderValue,
    riskDollars: preview.riskDollars,
    riskPct: preview.riskPct,
    requiredMargin,
    expectedProfit: preview.expectedProfit,
    rr: preview.rr,
  };
}

export interface RiskRewardInput {
  side: "long" | "short";
  entry: number;
  stopLoss: number;
  takeProfit: number;
  winRatePct?: number;
}

export interface RiskRewardResult {
  valid: boolean;
  riskAmount: number;
  riskPct: number;
  rewardAmount: number;
  rewardPct: number;
  rr: number;
  breakevenWinRatePct: number;
  expectancyR: number | null;
}

export function calculateRiskReward(input: RiskRewardInput): RiskRewardResult {
  const { side, entry, stopLoss, takeProfit, winRatePct } = input;
  const invalid: RiskRewardResult = {
    valid: false,
    riskAmount: 0,
    riskPct: 0,
    rewardAmount: 0,
    rewardPct: 0,
    rr: 0,
    breakevenWinRatePct: 0,
    expectancyR: null,
  };

  if (
    !Number.isFinite(entry) ||
    entry <= 0 ||
    !Number.isFinite(stopLoss) ||
    stopLoss <= 0 ||
    !Number.isFinite(takeProfit) ||
    takeProfit <= 0
  ) {
    return invalid;
  }

  const slValid = side === "long" ? stopLoss < entry : stopLoss > entry;
  const tpValid = side === "long" ? takeProfit > entry : takeProfit < entry;
  if (!slValid || !tpValid) return invalid;

  const riskAmount = Math.abs(entry - stopLoss);
  const rewardAmount = Math.abs(takeProfit - entry);
  if (riskAmount <= 0 || rewardAmount <= 0) return invalid;

  const rr = rewardAmount / riskAmount;
  const riskPct = (riskAmount / entry) * 100;
  const rewardPct = (rewardAmount / entry) * 100;
  const breakevenWinRatePct = (100 / (1 + rr));

  let expectancyR: number | null = null;
  if (typeof winRatePct === "number" && Number.isFinite(winRatePct)) {
    const wr = Math.max(0, Math.min(100, winRatePct)) / 100;
    expectancyR = wr * rr - (1 - wr) * 1;
  }

  return {
    valid: true,
    riskAmount,
    riskPct,
    rewardAmount,
    rewardPct,
    rr,
    breakevenWinRatePct,
    expectancyR,
  };
}

export type SupportedPivotMethod = Extract<
  PivotType,
  "classic" | "fibonacci" | "camarilla" | "woodie"
>;

export interface PivotCalculatorInput {
  high: number;
  low: number;
  close: number;
  method: SupportedPivotMethod;
}

export interface PivotLevelRow {
  label: string;
  price: number;
  kind: "resistance" | "pivot" | "support";
}

export function calculatePivotPoints(input: PivotCalculatorInput): {
  valid: boolean;
  levels: PivotLevels | null;
  rows: PivotLevelRow[];
} {
  const { high, low, close, method } = input;
  if (
    !Number.isFinite(high) ||
    !Number.isFinite(low) ||
    !Number.isFinite(close) ||
    high <= 0 ||
    low <= 0 ||
    close <= 0 ||
    high < low
  ) {
    return { valid: false, levels: null, rows: [] };
  }

  const levels = computePivotLevels(high, low, close, method, close);
  const rows: PivotLevelRow[] = [];

  const pushIfNum = (label: string, val: number | undefined, kind: PivotLevelRow["kind"]) => {
    if (typeof val === "number" && Number.isFinite(val)) {
      rows.push({ label, price: val, kind });
    }
  };

  pushIfNum("R5", levels.r5, "resistance");
  pushIfNum("R4", levels.r4, "resistance");
  pushIfNum("R3", levels.r3, "resistance");
  pushIfNum("R2", levels.r2, "resistance");
  pushIfNum("R1", levels.r1, "resistance");
  pushIfNum("PP", levels.p, "pivot");
  pushIfNum("S1", levels.s1, "support");
  pushIfNum("S2", levels.s2, "support");
  pushIfNum("S3", levels.s3, "support");
  pushIfNum("S4", levels.s4, "support");
  pushIfNum("S5", levels.s5, "support");

  return { valid: true, levels, rows };
}

export interface CompoundGrowthInput {
  startingCapital: number;
  ratePerPeriodPct: number;
  periods: number;
  contributionPerPeriod?: number;
}

export interface CompoundGrowthRow {
  period: number;
  startBalance: number;
  profit: number;
  contribution: number;
  endBalance: number;
  cumulativeReturnPct: number;
}

export interface CompoundGrowthResult {
  finalBalance: number;
  totalProfit: number;
  totalContributions: number;
  totalReturnPct: number;
  multiplier: number;
  rows: CompoundGrowthRow[];
}

export function calculateCompoundGrowth(input: CompoundGrowthInput): CompoundGrowthResult {
  const start = Number.isFinite(input.startingCapital) ? Math.max(0, input.startingCapital) : 0;
  const rate = Number.isFinite(input.ratePerPeriodPct) ? input.ratePerPeriodPct / 100 : 0;
  const periods = Math.max(1, Math.min(500, Math.round(Number.isFinite(input.periods) ? input.periods : 1)));
  const contribution = Number.isFinite(input.contributionPerPeriod)
    ? Number(input.contributionPerPeriod)
    : 0;

  let balance = start;
  let totalProfit = 0;
  let totalContributions = 0;
  const rows: CompoundGrowthRow[] = [];

  for (let p = 1; p <= periods; p += 1) {
    const startBalance = balance;
    const profit = startBalance * rate;
    const endBalance = Math.max(0, startBalance + profit + contribution);
    totalProfit += profit;
    totalContributions += contribution;
    const invested = start + totalContributions;
    const cumulativeReturnPct = invested > 0 ? ((endBalance - invested) / invested) * 100 : 0;
    rows.push({
      period: p,
      startBalance,
      profit,
      contribution,
      endBalance,
      cumulativeReturnPct,
    });
    balance = endBalance;
  }

  const totalInvested = start + totalContributions;
  const totalReturnPct = totalInvested > 0 ? ((balance - totalInvested) / totalInvested) * 100 : 0;
  const multiplier = start > 0 ? balance / start : 0;

  return {
    finalBalance: balance,
    totalProfit,
    totalContributions,
    totalReturnPct,
    multiplier,
    rows,
  };
}

export type MarketSessionId = "sydney" | "tokyo" | "london" | "new_york";

export interface MarketSessionStatus {
  id: MarketSessionId;
  code: "SYD" | "TYO" | "LDN" | "NYC";
  nameAr: string;
  nameEn: string;
  openHourUtc: number;
  closeHourUtc: number;
  isOpen: boolean;
  nextTransitionMs: number;
  progressPct: number;
}

export interface SessionOverlapStatus {
  id: "syd-tyo" | "tyo-ldn" | "ldn-nyc";
  labelAr: string;
  labelEn: string;
  windowUtc: string;
  active: boolean;
  peakLiquidity?: boolean;
}

export interface GlobalSessionsSnapshot {
  utcNowIso: string;
  isWeekendClosed: boolean;
  utcHourFloat: number;
  sessions: MarketSessionStatus[];
  overlaps: SessionOverlapStatus[];
}

interface SessionDef {
  id: MarketSessionId;
  code: "SYD" | "TYO" | "LDN" | "NYC";
  nameAr: string;
  nameEn: string;
  openHourUtc: number;
  closeHourUtc: number;
}

const SESSION_DEFS: readonly SessionDef[] = [
  { id: "sydney", code: "SYD", nameAr: "سيدني", nameEn: "Sydney", openHourUtc: 22, closeHourUtc: 7 },
  { id: "tokyo", code: "TYO", nameAr: "طوكيو", nameEn: "Tokyo", openHourUtc: 0, closeHourUtc: 9 },
  { id: "london", code: "LDN", nameAr: "لندن", nameEn: "London", openHourUtc: 8, closeHourUtc: 17 },
  { id: "new_york", code: "NYC", nameAr: "نيويورك", nameEn: "New York", openHourUtc: 13, closeHourUtc: 22 },
];

const HOUR_MS = 3_600_000;

function isHourInWindow(hourFloat: number, openHour: number, closeHour: number): boolean {
  if (openHour < closeHour) {
    return hourFloat >= openHour && hourFloat < closeHour;
  }
  return hourFloat >= openHour || hourFloat < closeHour;
}

function durationHours(openHour: number, closeHour: number): number {
  return openHour < closeHour ? closeHour - openHour : 24 - openHour + closeHour;
}

function computeNextTransitionMs(
  now: Date,
  openHour: number,
  closeHour: number,
  isOpen: boolean,
  isWeekendClosed: boolean
): number {
  const utcHourFloat =
    now.getUTCHours() +
    now.getUTCMinutes() / 60 +
    now.getUTCSeconds() / 3600 +
    now.getUTCMilliseconds() / HOUR_MS;

  if (isWeekendClosed) {
    // Next Sunday 22:00 UTC market reopen, then offset to session open
    const day = now.getUTCDay();
    const daysUntilSunday = day === 0 ? 0 : 7 - day;
    const reopenUtc = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate() + daysUntilSunday,
      22,
      0,
      0,
      0
    );
    const offsetAfterReopen =
      openHour >= 22 ? openHour - 22 : openHour + 2;
    const targetMs = reopenUtc + offsetAfterReopen * HOUR_MS;
    return Math.max(0, targetMs - now.getTime());
  }

  const targetHour = isOpen ? closeHour : openHour;
  let deltaHours = targetHour - utcHourFloat;
  if (deltaHours <= 0) deltaHours += 24;
  return Math.max(0, Math.round(deltaHours * HOUR_MS));
}

export function computeGlobalSessionsState(now: Date): GlobalSessionsSnapshot {
  const day = now.getUTCDay(); // 0=Sun, 5=Fri, 6=Sat
  const utcHourFloat =
    now.getUTCHours() +
    now.getUTCMinutes() / 60 +
    now.getUTCSeconds() / 3600 +
    now.getUTCMilliseconds() / HOUR_MS;

  const isWeekendClosed =
    day === 6 ||
    (day === 5 && utcHourFloat >= 22) ||
    (day === 0 && utcHourFloat < 22);

  const sessions: MarketSessionStatus[] = SESSION_DEFS.map((def) => {
    const inWindow = isHourInWindow(utcHourFloat, def.openHourUtc, def.closeHourUtc);
    const isOpen = !isWeekendClosed && inWindow;
    const totalHours = durationHours(def.openHourUtc, def.closeHourUtc);
    let progressPct = 0;
    if (isOpen) {
      const elapsed =
        def.openHourUtc < def.closeHourUtc
          ? utcHourFloat - def.openHourUtc
          : utcHourFloat >= def.openHourUtc
            ? utcHourFloat - def.openHourUtc
            : 24 - def.openHourUtc + utcHourFloat;
      progressPct = Math.max(0, Math.min(100, (elapsed / totalHours) * 100));
    }

    return {
      id: def.id,
      code: def.code,
      nameAr: def.nameAr,
      nameEn: def.nameEn,
      openHourUtc: def.openHourUtc,
      closeHourUtc: def.closeHourUtc,
      isOpen,
      nextTransitionMs: computeNextTransitionMs(
        now,
        def.openHourUtc,
        def.closeHourUtc,
        isOpen,
        isWeekendClosed
      ),
      progressPct,
    };
  });

  const overlaps: SessionOverlapStatus[] = [
    {
      id: "syd-tyo",
      labelAr: "سيدني – طوكيو",
      labelEn: "Sydney–Tokyo",
      windowUtc: "00:00–07:00 UTC",
      active: !isWeekendClosed && utcHourFloat >= 0 && utcHourFloat < 7,
    },
    {
      id: "tyo-ldn",
      labelAr: "طوكيو – لندن",
      labelEn: "Tokyo–London",
      windowUtc: "08:00–09:00 UTC",
      active: !isWeekendClosed && utcHourFloat >= 8 && utcHourFloat < 9,
    },
    {
      id: "ldn-nyc",
      labelAr: "لندن – نيويورك",
      labelEn: "London–New York",
      windowUtc: "13:00–17:00 UTC",
      active: !isWeekendClosed && utcHourFloat >= 13 && utcHourFloat < 17,
      peakLiquidity: true,
    },
  ];

  return {
    utcNowIso: now.toISOString(),
    isWeekendClosed,
    utcHourFloat,
    sessions,
    overlaps,
  };
}

export function formatCountdownMs(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const hh = String(hours).padStart(2, "0");
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return days > 0 ? `${days}d ${hh}:${mm}:${ss}` : `${hh}:${mm}:${ss}`;
}

// ============================================================
// Phase D2 — Remaining G-16 Calculators (10/10 Tools Hub)
// ============================================================

export type PipPairType = "fx_major" | "fx_jpy" | "gold" | "crypto";

export interface PipValueInput {
  pairType: PipPairType;
  lotSize: number;
  contractSize?: number;
  pipSize?: number;
  price: number;
  quoteToAccountRate?: number;
}

export interface PipValueResult {
  valid: boolean;
  pipSize: number;
  pipValuePerLot: number;
  positionPipValue: number;
  valuePer10Pips: number;
}

const PIP_DEFAULTS: Record<PipPairType, { contractSize: number; pipSize: number }> = {
  fx_major: { contractSize: 100_000, pipSize: 0.0001 },
  fx_jpy: { contractSize: 100_000, pipSize: 0.01 },
  gold: { contractSize: 100, pipSize: 0.01 },
  crypto: { contractSize: 1, pipSize: 1 },
};

export function calculatePipValue(input: PipValueInput): PipValueResult {
  const invalid: PipValueResult = {
    valid: false,
    pipSize: 0,
    pipValuePerLot: 0,
    positionPipValue: 0,
    valuePer10Pips: 0,
  };
  const defaults = PIP_DEFAULTS[input.pairType];
  if (!defaults) return invalid;

  const lotSize = input.lotSize;
  const price = input.price;
  const contractSize = input.contractSize ?? defaults.contractSize;
  const pipSize = input.pipSize ?? defaults.pipSize;
  const quoteToAccountRate =
    input.quoteToAccountRate !== undefined
      ? input.quoteToAccountRate
      : input.pairType === "fx_jpy" && Number.isFinite(price) && price > 0
        ? 1 / price
        : 1;

  if (
    !Number.isFinite(lotSize) ||
    lotSize <= 0 ||
    !Number.isFinite(price) ||
    price <= 0 ||
    !Number.isFinite(contractSize) ||
    contractSize <= 0 ||
    !Number.isFinite(pipSize) ||
    pipSize <= 0 ||
    !Number.isFinite(quoteToAccountRate) ||
    quoteToAccountRate <= 0
  ) {
    return invalid;
  }

  const pipValuePerLot = contractSize * pipSize * quoteToAccountRate;
  const positionPipValue = pipValuePerLot * lotSize;
  const valuePer10Pips = positionPipValue * 10;

  if (
    !Number.isFinite(pipValuePerLot) ||
    !Number.isFinite(positionPipValue) ||
    !Number.isFinite(valuePer10Pips)
  ) {
    return invalid;
  }

  return {
    valid: true,
    pipSize,
    pipValuePerLot,
    positionPipValue,
    valuePer10Pips,
  };
}

export interface DrawdownRecoveryInput {
  drawdownPct: number;
  balance?: number;
  avgMonthlyReturnPct?: number;
}

export interface DrawdownRecoveryResult {
  valid: boolean;
  gainNeededPct: number;
  remainingCapital: number;
  lossAmount: number;
  monthsToRecover: number | null;
}

export function calculateDrawdownRecovery(
  input: DrawdownRecoveryInput
): DrawdownRecoveryResult {
  const invalid: DrawdownRecoveryResult = {
    valid: false,
    gainNeededPct: 0,
    remainingCapital: 0,
    lossAmount: 0,
    monthsToRecover: null,
  };

  const { drawdownPct, balance = 0, avgMonthlyReturnPct } = input;
  if (
    !Number.isFinite(drawdownPct) ||
    drawdownPct <= 0 ||
    drawdownPct >= 100 ||
    !Number.isFinite(balance) ||
    balance < 0
  ) {
    return invalid;
  }

  const gainNeededPct = (drawdownPct / (100 - drawdownPct)) * 100;
  const lossAmount = balance * (drawdownPct / 100);
  const remainingCapital = balance - lossAmount;

  let monthsToRecover: number | null = null;
  if (
    typeof avgMonthlyReturnPct === "number" &&
    Number.isFinite(avgMonthlyReturnPct) &&
    avgMonthlyReturnPct > 0
  ) {
    const rawMonths =
      Math.log(1 + gainNeededPct / 100) / Math.log(1 + avgMonthlyReturnPct / 100);
    monthsToRecover = Number.isFinite(rawMonths) ? rawMonths : null;
  }

  if (
    !Number.isFinite(gainNeededPct) ||
    !Number.isFinite(lossAmount) ||
    !Number.isFinite(remainingCapital)
  ) {
    return invalid;
  }

  return {
    valid: true,
    gainNeededPct,
    remainingCapital,
    lossAmount,
    monthsToRecover,
  };
}

export interface RiskOfRuinInput {
  winRatePct: number;
  avgWinR: number;
  avgLossR: number;
  riskPerTradePct: number;
  drawdownThresholdPct?: number;
}

export interface RiskOfRuinResult {
  valid: boolean;
  edgePerTradeR: number;
  riskOfRuinPct: number;
  consecutiveLossesToThreshold: number;
  kellyPct: number;
}

export function calculateRiskOfRuin(input: RiskOfRuinInput): RiskOfRuinResult {
  const invalid: RiskOfRuinResult = {
    valid: false,
    edgePerTradeR: 0,
    riskOfRuinPct: 0,
    consecutiveLossesToThreshold: 0,
    kellyPct: 0,
  };

  const {
    winRatePct,
    avgWinR,
    avgLossR,
    riskPerTradePct,
    drawdownThresholdPct = 50,
  } = input;

  if (
    !Number.isFinite(winRatePct) ||
    winRatePct <= 0 ||
    winRatePct >= 100 ||
    !Number.isFinite(avgWinR) ||
    avgWinR <= 0 ||
    !Number.isFinite(avgLossR) ||
    avgLossR <= 0 ||
    !Number.isFinite(riskPerTradePct) ||
    riskPerTradePct <= 0 ||
    riskPerTradePct >= 100 ||
    !Number.isFinite(drawdownThresholdPct) ||
    drawdownThresholdPct <= 0 ||
    drawdownThresholdPct > 100
  ) {
    return invalid;
  }

  const p = winRatePct / 100;
  const q = 1 - p;
  const edgePerTradeR = p * avgWinR - q * avgLossR;
  const payoffRatio = avgWinR / avgLossR;
  const kellyPct = (p - q / payoffRatio) * 100;

  const lossFracPerTrade = (riskPerTradePct * avgLossR) / 100;
  let consecutiveLossesToThreshold = 1;
  if (lossFracPerTrade < 1) {
    if (drawdownThresholdPct >= 100) {
      consecutiveLossesToThreshold = Math.max(1, Math.ceil(1 / lossFracPerTrade));
    } else {
      const raw =
        Math.log(1 - drawdownThresholdPct / 100) / Math.log(1 - lossFracPerTrade);
      consecutiveLossesToThreshold = Number.isFinite(raw) ? Math.max(1, Math.ceil(raw)) : 1;
    }
  }

  let riskOfRuinPct: number;
  if (edgePerTradeR <= 0) {
    riskOfRuinPct = 100;
  } else {
    const absSum = p * avgWinR + q * avgLossR;
    const edgeNorm = absSum > 0 ? Math.min(0.999999, edgePerTradeR / absSum) : 0;
    const units = drawdownThresholdPct / (riskPerTradePct * avgLossR);
    const ratio = (1 - edgeNorm) / (1 + edgeNorm);
    const rawRor = Math.pow(ratio, units) * 100;
    riskOfRuinPct = Number.isFinite(rawRor) ? Math.max(0, Math.min(100, rawRor)) : 0;
  }

  if (!Number.isFinite(edgePerTradeR) || !Number.isFinite(kellyPct)) {
    return invalid;
  }

  return {
    valid: true,
    edgePerTradeR,
    riskOfRuinPct,
    consecutiveLossesToThreshold,
    kellyPct,
  };
}

export interface StandaloneMarginInput {
  price: number;
  qty: number;
  leverage: number;
  contractMultiplier?: number;
  availableBalance?: number;
}

export interface StandaloneMarginResult {
  valid: boolean;
  notionalValue: number;
  requiredMargin: number;
  marginPct: number;
  freeMarginAfter?: number;
}

export function calculateStandaloneMargin(
  input: StandaloneMarginInput
): StandaloneMarginResult {
  const invalid: StandaloneMarginResult = {
    valid: false,
    notionalValue: 0,
    requiredMargin: 0,
    marginPct: 0,
  };

  const { price, qty, leverage, contractMultiplier = 1, availableBalance } = input;
  if (
    !Number.isFinite(price) ||
    price <= 0 ||
    !Number.isFinite(qty) ||
    qty <= 0 ||
    !Number.isFinite(leverage) ||
    leverage <= 0 ||
    !Number.isFinite(contractMultiplier) ||
    contractMultiplier <= 0
  ) {
    return invalid;
  }

  if (
    availableBalance !== undefined &&
    (!Number.isFinite(availableBalance) || availableBalance < 0)
  ) {
    return invalid;
  }

  const notionalValue = price * qty * contractMultiplier;
  const requiredMargin = notionalValue / leverage;
  const marginPct = (1 / leverage) * 100;
  const freeMarginAfter =
    availableBalance !== undefined ? availableBalance - requiredMargin : undefined;

  if (
    !Number.isFinite(notionalValue) ||
    !Number.isFinite(requiredMargin) ||
    !Number.isFinite(marginPct) ||
    (freeMarginAfter !== undefined && !Number.isFinite(freeMarginAfter))
  ) {
    return invalid;
  }

  return {
    valid: true,
    notionalValue,
    requiredMargin,
    marginPct,
    ...(freeMarginAfter !== undefined ? { freeMarginAfter } : {}),
  };
}

export interface StandalonePnlInput {
  side: "long" | "short";
  entryPrice: number;
  exitPrice: number;
  qty: number;
  feePct?: number;
  leverage?: number;
}

export interface StandalonePnlResult {
  valid: boolean;
  grossPnl: number;
  totalFees: number;
  netPnl: number;
  returnPct: number;
  roePct: number;
}

export function calculateStandalonePnl(
  input: StandalonePnlInput
): StandalonePnlResult {
  const invalid: StandalonePnlResult = {
    valid: false,
    grossPnl: 0,
    totalFees: 0,
    netPnl: 0,
    returnPct: 0,
    roePct: 0,
  };

  const { side, entryPrice, exitPrice, qty, feePct = 0, leverage = 1 } = input;
  if (
    !Number.isFinite(entryPrice) ||
    entryPrice <= 0 ||
    !Number.isFinite(exitPrice) ||
    exitPrice <= 0 ||
    !Number.isFinite(qty) ||
    qty <= 0 ||
    !Number.isFinite(feePct) ||
    feePct < 0 ||
    !Number.isFinite(leverage) ||
    leverage <= 0
  ) {
    return invalid;
  }

  const entryNotional = entryPrice * qty;
  const exitNotional = exitPrice * qty;
  const grossPnl =
    (side === "long" ? exitPrice - entryPrice : entryPrice - exitPrice) * qty;
  const totalFees = (entryNotional + exitNotional) * (feePct / 100);
  const netPnl = grossPnl - totalFees;
  const returnPct = entryNotional > 0 ? (netPnl / entryNotional) * 100 : 0;
  const roePct = returnPct * leverage;

  if (
    !Number.isFinite(grossPnl) ||
    !Number.isFinite(totalFees) ||
    !Number.isFinite(netPnl) ||
    !Number.isFinite(returnPct) ||
    !Number.isFinite(roePct)
  ) {
    return invalid;
  }

  return {
    valid: true,
    grossPnl,
    totalFees,
    netPnl,
    returnPct,
    roePct,
  };
}
