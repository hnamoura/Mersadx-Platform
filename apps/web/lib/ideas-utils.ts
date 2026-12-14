export interface AnalystPrediction {
  id: string;
  user_id?: string | null;
  author_name: string;
  symbol: string;
  timeframe: string;
  direction: "long" | "short";
  entry_price: number;
  stop_price: number;
  target_price: number;
  status: string;
  pnl_pct?: number | null;
  notes?: string | null;
  created_at?: string | null;
}

export function isWinPrediction(p: AnalystPrediction): boolean {
  if (p.status === "hit_target" || p.status === "hit_tp") return true;
  if (p.status === "closed" && typeof p.pnl_pct === "number" && p.pnl_pct > 0) return true;
  return false;
}

export function isLossPrediction(p: AnalystPrediction): boolean {
  if (p.status === "stopped" || p.status === "hit_sl") return true;
  if (p.status === "closed" && typeof p.pnl_pct === "number" && p.pnl_pct < 0) return true;
  return false;
}

export function isResolvedPrediction(p: AnalystPrediction): boolean {
  return p.status !== "open";
}

export function computePlannedRR(p: AnalystPrediction): number {
  const risk = Math.abs(p.entry_price - p.stop_price);
  const reward = Math.abs(p.target_price - p.entry_price);
  return risk > 1e-9 ? reward / risk : 0;
}

export function computeRealizedR(p: AnalystPrediction): number {
  if (p.status === "hit_target" || p.status === "hit_tp") {
    return Number(computePlannedRR(p).toFixed(2));
  }
  if (p.status === "stopped" || p.status === "hit_sl") {
    return -1;
  }
  if (typeof p.pnl_pct === "number" && p.entry_price > 0) {
    const riskPct = (Math.abs(p.entry_price - p.stop_price) / p.entry_price) * 100;
    if (riskPct > 1e-6) {
      return Number(Math.max(-3, Math.min(10, p.pnl_pct / riskPct)).toFixed(2));
    }
  }
  return 0;
}

export interface AnalystStats {
  key: string;
  authorName: string;
  totalCalls: number;
  openCalls: number;
  resolvedCalls: number;
  wins: number;
  losses: number;
  winRatePct: number;
  avgR: number;
  totalR: number;
  eloScore: number;
  rCurve: number[];
}

export function computeAnalystStats(
  predictions: AnalystPrediction[]
): AnalystStats[] {
  const groups = new Map<string, { authorName: string; rows: AnalystPrediction[] }>();
  for (const p of predictions) {
    const key = String(p.user_id || p.author_name || "analyst");
    const existing = groups.get(key);
    if (existing) {
      existing.rows.push(p);
    } else {
      groups.set(key, { authorName: p.author_name || "Analyst", rows: [p] });
    }
  }

  const out: AnalystStats[] = [];
  for (const [key, g] of groups.entries()) {
    const ordered = [...g.rows].sort((a, b) =>
      String(a.created_at || "").localeCompare(String(b.created_at || ""))
    );
    let wins = 0;
    let losses = 0;
    let openCalls = 0;
    let resolvedCalls = 0;
    let totalR = 0;
    let elo = 1000;
    const rCurve: number[] = [0];

    for (const p of ordered) {
      if (!isResolvedPrediction(p)) {
        openCalls++;
        continue;
      }
      resolvedCalls++;
      const rVal = computeRealizedR(p);
      totalR += rVal;
      rCurve.push(Number(totalR.toFixed(2)));
      if (isWinPrediction(p)) {
        wins++;
        elo += Math.round(16 + Math.min(20, Math.max(4, rVal * 6)));
      } else if (isLossPrediction(p)) {
        losses++;
        elo = Math.max(600, elo - 14);
      }
    }

    const winRatePct = resolvedCalls > 0 ? (wins / resolvedCalls) * 100 : 0;
    const avgR = resolvedCalls > 0 ? totalR / resolvedCalls : 0;

    out.push({
      key,
      authorName: g.authorName,
      totalCalls: g.rows.length,
      openCalls,
      resolvedCalls,
      wins,
      losses,
      winRatePct: Number(winRatePct.toFixed(1)),
      avgR: Number(avgR.toFixed(2)),
      totalR: Number(totalR.toFixed(2)),
      eloScore: elo,
      rCurve,
    });
  }

  return out.sort((a, b) => b.eloScore - a.eloScore || b.wins - a.wins || b.totalCalls - a.totalCalls);
}
