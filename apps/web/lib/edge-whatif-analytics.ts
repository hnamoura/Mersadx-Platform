import type { JournalTradeEntry } from "@/lib/trade-journal";
import type { StrategyTrade } from "@/lib/scripting/mersadscript/evaluator";

export interface NormalizedAnalyticsTrade {
  id: string;
  pnl: number;
  rMultiple?: number;
  openedAt: number;
  closedAt: number;
  maeR?: number;
  mfeR?: number;
  entryPrice?: number;
  sl?: number;
  side?: "buy" | "sell";
}

export type WhatIfSession = "all" | "asia" | "london" | "new_york";

export interface WhatIfFilters {
  skipWeekdays?: number[]; // 0=Sun..6=Sat (UTC)
  removeWorstPct?: number; // 0..25
  dailyLossCapR?: number | null; // e.g. 2 => skip remaining trades for UTC day once cumulative R <= -2
  session?: WhatIfSession;
}

export interface MaeMfeSummary {
  avgMaeR: number;
  avgMfeR: number;
  captureRatio: number | null;
  sampleCount: number;
}

export interface DayHourCell {
  day: number; // 0=Sun..6=Sat (UTC)
  hour: number; // 0..23 (UTC)
  trades: number;
  wins: number;
  netPnl: number;
  winRate: number;
}

export type HoldTimeBucketLabel = "<15m" | "15m–1h" | "1h–4h" | "4h–1d" | ">1d";

export interface HoldTimeBucketRow {
  bucket: HoldTimeBucketLabel;
  trades: number;
  wins: number;
  netPnl: number;
  avgR: number | null;
  winRate: number;
}

export interface EdgeStatsResult {
  maeMfe: MaeMfeSummary | null;
  dayHourMatrix: DayHourCell[];
  holdTimeBuckets: HoldTimeBucketRow[];
  totalTrades: number;
  hasRMultiples: boolean;
}

export interface WhatIfResult {
  baselineEquity: number[];
  simulatedEquity: number[];
  removedCount: number;
  baselineTrades: number;
  simulatedTrades: number;
  baselineNetPnl: number;
  simulatedNetPnl: number;
  deltaPnl: number;
  baselineWinRate: number;
  simulatedWinRate: number;
  baselineMaxDdPct: number;
  simulatedMaxDdPct: number;
}

const HOLD_BUCKET_LABELS: readonly HoldTimeBucketLabel[] = [
  "<15m",
  "15m–1h",
  "1h–4h",
  "4h–1d",
  ">1d",
];

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

function isValidTimestamp(ts: unknown): ts is number {
  return typeof ts === "number" && Number.isFinite(ts) && ts > 0;
}

function toHoldBucket(durationMs: number): HoldTimeBucketLabel {
  const mins = durationMs / 60_000;
  if (mins < 15) return "<15m";
  if (mins < 60) return "15m–1h";
  if (mins < 240) return "1h–4h";
  if (mins < 1440) return "4h–1d";
  return ">1d";
}

function toUtcDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function matchesSession(utcHour: number, session: WhatIfSession): boolean {
  if (session === "all") return true;
  if (session === "asia") return utcHour >= 0 && utcHour < 8;
  if (session === "london") return utcHour >= 8 && utcHour < 13;
  // new_york: 13:00–21:59 UTC
  return utcHour >= 13 && utcHour < 22;
}

function computeEquityAndStats(
  trades: readonly NormalizedAnalyticsTrade[],
  startingEquity: number
): {
  equity: number[];
  netPnl: number;
  winRate: number;
  maxDdPct: number;
} {
  const equity: number[] = [startingEquity];
  if (trades.length === 0) {
    return { equity, netPnl: 0, winRate: 0, maxDdPct: 0 };
  }
  let cur = startingEquity;
  let peak = startingEquity;
  let maxDdPct = 0;
  let wins = 0;
  for (const t of trades) {
    const pnl = isFiniteNum(t.pnl) ? t.pnl : 0;
    if (pnl > 0) wins += 1;
    cur += pnl;
    equity.push(cur);
    if (cur > peak) peak = cur;
    if (peak > 0) {
      const dd = ((peak - cur) / peak) * 100;
      if (dd > maxDdPct) maxDdPct = dd;
    }
  }
  const netPnl = cur - startingEquity;
  const winRate = (wins / trades.length) * 100;
  return {
    equity,
    netPnl: Number.isFinite(netPnl) ? netPnl : 0,
    winRate: Number.isFinite(winRate) ? winRate : 0,
    maxDdPct: Number.isFinite(maxDdPct) ? maxDdPct : 0,
  };
}

export function fromJournalEntries(
  entries: readonly JournalTradeEntry[]
): NormalizedAnalyticsTrade[] {
  return entries.map((e) => {
    const maybeExt = e as JournalTradeEntry & { maeR?: number; mfeR?: number };
    return {
      id: e.id,
      pnl: isFiniteNum(e.realizedPnl) ? e.realizedPnl : 0,
      rMultiple: isFiniteNum(e.rMultiple) ? e.rMultiple : undefined,
      openedAt: e.openedAt,
      closedAt: e.closedAt,
      maeR: isFiniteNum(maybeExt.maeR) ? maybeExt.maeR : undefined,
      mfeR: isFiniteNum(maybeExt.mfeR) ? maybeExt.mfeR : undefined,
      entryPrice: isFiniteNum(e.entryPrice) ? e.entryPrice : undefined,
      sl: isFiniteNum(e.sl) ? e.sl : undefined,
      side: e.side,
    };
  });
}

export function fromStrategyTrades(
  trades: readonly StrategyTrade[]
): NormalizedAnalyticsTrade[] {
  return trades.map((tr, idx) => {
    const maybeExt = tr as StrategyTrade & {
      rMultiple?: number;
      maeR?: number;
      mfeR?: number;
      sl?: number;
    };
    return {
      id: `strat-${idx}-${isValidTimestamp(tr.entryTime) ? tr.entryTime : idx}`,
      pnl: isFiniteNum(tr.pnl) ? tr.pnl : 0,
      rMultiple: isFiniteNum(maybeExt.rMultiple) ? maybeExt.rMultiple : undefined,
      openedAt: tr.entryTime,
      closedAt: tr.exitTime,
      maeR: isFiniteNum(maybeExt.maeR) ? maybeExt.maeR : undefined,
      mfeR: isFiniteNum(maybeExt.mfeR) ? maybeExt.mfeR : undefined,
      entryPrice: isFiniteNum(tr.entryPrice) ? tr.entryPrice : undefined,
      sl: isFiniteNum(maybeExt.sl) ? maybeExt.sl : undefined,
      side: tr.side,
    };
  });
}

/**
 * Computes strictly real edge statistics from normalized trade fields.
 * Never fabricates MAE/MFE values — returns `maeMfe: null` when excursion fields are absent.
 */
export function computeEdgeStats(
  trades: readonly NormalizedAnalyticsTrade[]
): EdgeStatsResult {
  const matrix: DayHourCell[] = [];
  for (let day = 0; day < 7; day++) {
    for (let hour = 0; hour < 24; hour++) {
      matrix.push({ day, hour, trades: 0, wins: 0, netPnl: 0, winRate: 0 });
    }
  }

  const bucketMap = new Map<
    HoldTimeBucketLabel,
    { trades: number; wins: number; netPnl: number; rSum: number; rCount: number }
  >();
  for (const label of HOLD_BUCKET_LABELS) {
    bucketMap.set(label, { trades: 0, wins: 0, netPnl: 0, rSum: 0, rCount: 0 });
  }

  let maeSum = 0;
  let mfeSum = 0;
  let excursionCount = 0;
  let captureR = 0;
  let captureMfe = 0;
  let captureCount = 0;
  let hasRMultiples = false;

  for (const t of trades) {
    const pnl = isFiniteNum(t.pnl) ? t.pnl : 0;
    const isWin = pnl > 0;
    if (isFiniteNum(t.rMultiple)) hasRMultiples = true;

    // Real excursion data only — never fabricate MAE/MFE
    if (isFiniteNum(t.maeR) && isFiniteNum(t.mfeR)) {
      maeSum += Math.abs(t.maeR);
      mfeSum += Math.max(0, t.mfeR);
      excursionCount += 1;
      if (isFiniteNum(t.rMultiple) && t.mfeR > 0) {
        captureR += t.rMultiple;
        captureMfe += t.mfeR;
        captureCount += 1;
      }
    }

    // 7x24 UTC entry matrix (fall back to closedAt if openedAt is missing/invalid)
    const entryTs = isValidTimestamp(t.openedAt)
      ? t.openedAt
      : isValidTimestamp(t.closedAt)
        ? t.closedAt
        : null;
    if (entryTs !== null) {
      const d = new Date(entryTs);
      const day = d.getUTCDay();
      const hour = d.getUTCHours();
      const cell = matrix[day * 24 + hour];
      if (cell) {
        cell.trades += 1;
        if (isWin) cell.wins += 1;
        cell.netPnl += pnl;
      }
    }

    // Hold-time buckets
    if (isValidTimestamp(t.openedAt) && isValidTimestamp(t.closedAt) && t.closedAt >= t.openedAt) {
      const label = toHoldBucket(t.closedAt - t.openedAt);
      const b = bucketMap.get(label)!;
      b.trades += 1;
      if (isWin) b.wins += 1;
      b.netPnl += pnl;
      if (isFiniteNum(t.rMultiple)) {
        b.rSum += t.rMultiple;
        b.rCount += 1;
      }
    }
  }

  for (const cell of matrix) {
    cell.winRate = cell.trades > 0 ? (cell.wins / cell.trades) * 100 : 0;
  }

  const holdTimeBuckets: HoldTimeBucketRow[] = HOLD_BUCKET_LABELS.map((bucket) => {
    const b = bucketMap.get(bucket)!;
    return {
      bucket,
      trades: b.trades,
      wins: b.wins,
      netPnl: b.netPnl,
      avgR: b.rCount > 0 ? b.rSum / b.rCount : null,
      winRate: b.trades > 0 ? (b.wins / b.trades) * 100 : 0,
    };
  });

  let maeMfe: MaeMfeSummary | null = null;
  if (excursionCount > 0) {
    const avgMaeR = maeSum / excursionCount;
    const avgMfeR = mfeSum / excursionCount;
    const captureRatio =
      captureCount > 0 && captureMfe > 0 ? captureR / captureMfe : null;
    maeMfe = {
      avgMaeR: Number.isFinite(avgMaeR) ? avgMaeR : 0,
      avgMfeR: Number.isFinite(avgMfeR) ? avgMfeR : 0,
      captureRatio: captureRatio !== null && Number.isFinite(captureRatio) ? captureRatio : null,
      sampleCount: excursionCount,
    };
  }

  return {
    maeMfe,
    dayHourMatrix: matrix,
    holdTimeBuckets,
    totalTrades: trades.length,
    hasRMultiples,
  };
}

/**
 * Deterministic "What-If" equity re-simulator.
 * Guards against empty trades, startingEquity <= 0, invalid timestamps, and NaN/Infinity.
 */
export function simulateWhatIf(
  trades: readonly NormalizedAnalyticsTrade[],
  filters: WhatIfFilters,
  startingEquity: number
): WhatIfResult {
  const safeStart = isFiniteNum(startingEquity) && startingEquity > 0 ? startingEquity : 0;
  if (trades.length === 0 || safeStart <= 0) {
    return {
      baselineEquity: [safeStart],
      simulatedEquity: [safeStart],
      removedCount: 0,
      baselineTrades: 0,
      simulatedTrades: 0,
      baselineNetPnl: 0,
      simulatedNetPnl: 0,
      deltaPnl: 0,
      baselineWinRate: 0,
      simulatedWinRate: 0,
      baselineMaxDdPct: 0,
      simulatedMaxDdPct: 0,
    };
  }

  // Chronological order by closedAt (fallback openedAt, then original index)
  const sorted = trades
    .map((trade, idx) => ({
      trade,
      sortKey: isValidTimestamp(trade.closedAt)
        ? trade.closedAt
        : isValidTimestamp(trade.openedAt)
          ? trade.openedAt
          : idx,
      idx,
    }))
    .sort((a, b) => a.sortKey - b.sortKey || a.idx - b.idx)
    .map((x) => x.trade);

  const baseline = computeEquityAndStats(sorted, safeStart);

  const skipDays = new Set(
    (filters.skipWeekdays ?? []).filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
  );
  const session: WhatIfSession = filters.session ?? "all";
  const removeWorstPct = isFiniteNum(filters.removeWorstPct)
    ? Math.max(0, Math.min(25, filters.removeWorstPct))
    : 0;
  const dailyLossCapR =
    isFiniteNum(filters.dailyLossCapR) && filters.dailyLossCapR > 0
      ? filters.dailyLossCapR
      : null;

  // Step 1: Weekday & Session filters
  let kept = sorted.filter((t) => {
    const refTs = isValidTimestamp(t.openedAt)
      ? t.openedAt
      : isValidTimestamp(t.closedAt)
        ? t.closedAt
        : null;
    if (refTs !== null) {
      const d = new Date(refTs);
      if (skipDays.size > 0 && skipDays.has(d.getUTCDay())) return false;
      if (session !== "all" && !matchesSession(d.getUTCHours(), session)) return false;
    }
    return true;
  });

  // Step 2: Daily loss cap in R (skip rest of UTC day after cumulative daily R <= -cap)
  if (dailyLossCapR !== null) {
    const dailyR = new Map<string, number>();
    const lockedDays = new Set<string>();
    const afterCap: NormalizedAnalyticsTrade[] = [];
    for (const t of kept) {
      const refTs = isValidTimestamp(t.closedAt)
        ? t.closedAt
        : isValidTimestamp(t.openedAt)
          ? t.openedAt
          : null;
      if (refTs === null) {
        afterCap.push(t);
        continue;
      }
      const dayKey = toUtcDateKey(refTs);
      if (lockedDays.has(dayKey)) continue;
      afterCap.push(t);
      if (isFiniteNum(t.rMultiple)) {
        const nextR = (dailyR.get(dayKey) ?? 0) + t.rMultiple;
        dailyR.set(dayKey, nextR);
        if (nextR <= -dailyLossCapR) {
          lockedDays.add(dayKey);
        }
      }
    }
    kept = afterCap;
  }

  // Step 3: Remove worst X% losing trades (by PnL ascending)
  if (removeWorstPct > 0 && kept.length > 0) {
    const targetDrop = Math.round((kept.length * removeWorstPct) / 100);
    if (targetDrop > 0) {
      const losingIndices = kept
        .map((t, idx) => ({ idx, pnl: isFiniteNum(t.pnl) ? t.pnl : 0 }))
        .filter((x) => x.pnl < 0)
        .sort((a, b) => a.pnl - b.pnl)
        .slice(0, targetDrop)
        .map((x) => x.idx);
      const dropSet = new Set(losingIndices);
      kept = kept.filter((_, idx) => !dropSet.has(idx));
    }
  }

  const simulated = computeEquityAndStats(kept, safeStart);
  const deltaPnl = simulated.netPnl - baseline.netPnl;

  return {
    baselineEquity: baseline.equity,
    simulatedEquity: simulated.equity,
    removedCount: Math.max(0, sorted.length - kept.length),
    baselineTrades: sorted.length,
    simulatedTrades: kept.length,
    baselineNetPnl: baseline.netPnl,
    simulatedNetPnl: simulated.netPnl,
    deltaPnl: Number.isFinite(deltaPnl) ? deltaPnl : 0,
    baselineWinRate: baseline.winRate,
    simulatedWinRate: simulated.winRate,
    baselineMaxDdPct: baseline.maxDdPct,
    simulatedMaxDdPct: simulated.maxDdPct,
  };
}
