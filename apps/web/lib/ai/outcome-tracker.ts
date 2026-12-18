import type { SimpleBar } from "./elliott-engine";
import type { AIAnalysis } from "@/lib/supabase";
import type {
  AIHistoryOutcome,
  AIOutcomeStatus,
  AIOutcomeSummary,
  AISchoolAccuracyStat,
} from "./types";

function normalizeSym(sym: string): string {
  return sym.split("#")[0].trim().toUpperCase();
}

function extractTradeLevels(item: AIAnalysis): {
  bias: "bullish" | "bearish" | "neutral";
  direction: "long" | "short" | null;
  entry: number | null;
  stopLoss: number | null;
  tp1: number | null;
  tp2: number | null;
} {
  const meta = item.zones_json;
  const isObj = Boolean(meta && !Array.isArray(meta) && typeof meta === "object");
  const rawBias = isObj && typeof meta.bias === "string" ? meta.bias : "neutral";
  const bias: "bullish" | "bearish" | "neutral" =
    rawBias === "bullish" || rawBias === "bearish" ? rawBias : "neutral";

  const setup = isObj && meta.tradeSetup && typeof meta.tradeSetup === "object" ? meta.tradeSetup : null;
  if (
    setup &&
    Number.isFinite(Number(setup.entry)) &&
    Number.isFinite(Number(setup.stopLoss)) &&
    Number.isFinite(Number(setup.tp1))
  ) {
    const direction: "long" | "short" =
      setup.direction === "short" ? "short" : "long";
    return {
      bias,
      direction,
      entry: Number(setup.entry),
      stopLoss: Number(setup.stopLoss),
      tp1: Number(setup.tp1),
      tp2: Number.isFinite(Number(setup.tp2)) ? Number(setup.tp2) : null,
    };
  }

  return {
    bias,
    direction: null,
    entry: null,
    stopLoss: isObj && Number.isFinite(Number(meta.invalidationPrice)) ? Number(meta.invalidationPrice) : null,
    tp1: null,
    tp2: null,
  };
}

/**
 * Evaluate saved `ai_analyses` rows against subsequent OHLC bars to grade
 * historical calls (`Hit TP2`, `Hit TP1`, `Invalidated`, `Pending`) and compute
 * per-school hit rates and average R:R.
 */
export function evaluateAIHistoryOutcomes(
  history: AIAnalysis[],
  barsBySymbol: Record<string, SimpleBar[]>
): AIOutcomeSummary {
  const outcomes: AIHistoryOutcome[] = [];

  for (const item of history) {
    const symKey = normalizeSym(item.symbol);
    const allBars = barsBySymbol[symKey] ?? barsBySymbol[item.symbol] ?? [];
    const createdMs = Date.parse(item.created_at);
    const subsequentBars = Number.isFinite(createdMs)
      ? allBars.filter((b) => b.timestamp >= createdMs)
      : [];

    const levels = extractTradeLevels(item);
    const { direction, entry, stopLoss, tp1, tp2 } = levels;

    let status: AIOutcomeStatus = "Pending";
    let plannedRR: number | null = null;
    let realizedRR: number | null = null;

    if (direction && entry !== null && stopLoss !== null && tp1 !== null) {
      const risk = Math.abs(entry - stopLoss);
      const reward1 = Math.abs(tp1 - entry);
      const reward2 = tp2 !== null ? Math.abs(tp2 - entry) : reward1;
      plannedRR = risk > 0 ? Number((reward1 / risk).toFixed(2)) : null;

      let hitTp1 = false;
      for (const bar of subsequentBars) {
        if (direction === "long") {
          const slHit = bar.low <= stopLoss;
          const tp2Hit = tp2 !== null && bar.high >= tp2;
          const tp1Hit = bar.high >= tp1;

          if (slHit) {
            if (hitTp1) {
              status = "Hit TP1";
              realizedRR = risk > 0 ? Number((reward1 / risk).toFixed(2)) : null;
            } else {
              status = "Invalidated";
              realizedRR = -1;
            }
            break;
          }
          if (tp2Hit) {
            status = "Hit TP2";
            realizedRR = risk > 0 ? Number((reward2 / risk).toFixed(2)) : null;
            break;
          }
          if (tp1Hit) {
            hitTp1 = true;
            status = "Hit TP1";
            realizedRR = risk > 0 ? Number((reward1 / risk).toFixed(2)) : null;
          }
        } else {
          const slHit = bar.high >= stopLoss;
          const tp2Hit = tp2 !== null && bar.low <= tp2;
          const tp1Hit = bar.low <= tp1;

          if (slHit) {
            if (hitTp1) {
              status = "Hit TP1";
              realizedRR = risk > 0 ? Number((reward1 / risk).toFixed(2)) : null;
            } else {
              status = "Invalidated";
              realizedRR = -1;
            }
            break;
          }
          if (tp2Hit) {
            status = "Hit TP2";
            realizedRR = risk > 0 ? Number((reward2 / risk).toFixed(2)) : null;
            break;
          }
          if (tp1Hit) {
            hitTp1 = true;
            status = "Hit TP1";
            realizedRR = risk > 0 ? Number((reward1 / risk).toFixed(2)) : null;
          }
        }
      }
    }

    outcomes.push({
      id: item.id,
      symbol: item.symbol,
      timeframe: item.timeframe,
      school: item.school || "confluence",
      bias: levels.bias,
      status,
      entryPrice: entry,
      stopLoss,
      tp1,
      tp2,
      plannedRR,
      realizedRR,
      barsEvaluated: subsequentBars.length,
      createdAt: item.created_at,
    });
  }

  const aggregateStats = (
    groupKeyFn: (o: AIHistoryOutcome) => string,
    includeTf: boolean
  ): AISchoolAccuracyStat[] => {
    const map = new Map<string, AIHistoryOutcome[]>();
    for (const o of outcomes) {
      const k = groupKeyFn(o);
      const arr = map.get(k);
      if (arr) arr.push(o);
      else map.set(k, [o]);
    }
    const stats: AISchoolAccuracyStat[] = [];
    for (const [, rows] of map) {
      const total = rows.length;
      const hitTp1 = rows.filter((r) => r.status === "Hit TP1").length;
      const hitTp2 = rows.filter((r) => r.status === "Hit TP2").length;
      const invalidated = rows.filter((r) => r.status === "Invalidated").length;
      const pending = rows.filter((r) => r.status === "Pending").length;
      const resolved = hitTp1 + hitTp2 + invalidated;
      const hits = hitTp1 + hitTp2;
      const hitRatePct = resolved > 0 ? Math.round((hits / resolved) * 100) : 0;
      const rrValues = rows
        .map((r) => (r.status !== "Pending" ? r.realizedRR : r.plannedRR))
        .filter((v): v is number => v !== null && Number.isFinite(v));
      const avgRR =
        rrValues.length > 0
          ? Number((rrValues.reduce((a, b) => a + b, 0) / rrValues.length).toFixed(2))
          : 0;
      stats.push({
        school: rows[0].school,
        ...(includeTf ? { timeframe: rows[0].timeframe } : {}),
        total,
        resolved,
        hitTp1,
        hitTp2,
        invalidated,
        pending,
        hitRatePct,
        avgRR,
      });
    }
    return stats.sort((a, b) => b.total - a.total || b.hitRatePct - a.hitRatePct);
  };

  const bySchool = aggregateStats((o) => o.school, false);
  const bySchoolTimeframe = aggregateStats((o) => `${o.school}::${o.timeframe}`, true);

  const resolvedRows = outcomes.filter((o) => o.status !== "Pending");
  const totalHits = resolvedRows.filter((o) => o.status === "Hit TP1" || o.status === "Hit TP2").length;
  const overallHitRatePct =
    resolvedRows.length > 0 ? Math.round((totalHits / resolvedRows.length) * 100) : 0;
  const allRRs = resolvedRows
    .map((o) => o.realizedRR)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const overallAvgRR =
    allRRs.length > 0
      ? Number((allRRs.reduce((a, b) => a + b, 0) / allRRs.length).toFixed(2))
      : 0;

  return {
    outcomes,
    bySchool,
    bySchoolTimeframe,
    overallHitRatePct,
    overallAvgRR,
    resolvedCount: resolvedRows.length,
  };
}
