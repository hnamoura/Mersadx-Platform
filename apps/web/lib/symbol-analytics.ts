export interface DailyBarInput {
  openTime: number;
  high: number;
  low: number;
  close: number;
}

export interface PeriodPerformance {
  id: "1D" | "1W" | "1M" | "3M" | "6M" | "YTD" | "1Y";
  pct: number | null;
}

export interface SymbolAnalytics {
  high52w: number | null;
  low52w: number | null;
  ath: number | null;
  distFromAthPct: number | null;
  volatility30dPct: number | null;
  performance: PeriodPerformance[];
}

export function formatFundingCountdown(nextFundingTimeMs: number | null | undefined, nowMs: number): string | null {
  if (!nextFundingTimeMs || !Number.isFinite(nextFundingTimeMs)) return null;
  const diff = Math.max(0, Math.floor((nextFundingTimeMs - nowMs) / 1000));
  const h = Math.floor(diff / 3600);
  const m = Math.floor((diff % 3600) / 60);
  const s = diff % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

function pctChange(current: number, base: number | undefined | null): number | null {
  if (!Number.isFinite(current) || !base || !Number.isFinite(base) || base <= 0) return null;
  return ((current - base) / base) * 100;
}

function findCloseAtOrBefore(bars: DailyBarInput[], targetMs: number): number | null {
  for (let i = bars.length - 1; i >= 0; i--) {
    if (bars[i].openTime <= targetMs) return bars[i].close;
  }
  return null;
}

export function computeSymbolAnalytics(
  rawBars: DailyBarInput[],
  livePrice: number | undefined,
  isCrypto: boolean,
  nowMs = Date.now()
): SymbolAnalytics {
  const bars = rawBars
    .filter((b) => Number.isFinite(b.close) && b.close > 0 && Number.isFinite(b.high) && Number.isFinite(b.low))
    .slice()
    .sort((a, b) => a.openTime - b.openTime);

  if (bars.length === 0) {
    return {
      high52w: null,
      low52w: null,
      ath: null,
      distFromAthPct: null,
      volatility30dPct: null,
      performance: (["1D", "1W", "1M", "3M", "6M", "YTD", "1Y"] as const).map((id) => ({ id, pct: null })),
    };
  }

  const lastBar = bars[bars.length - 1];
  const current = livePrice && Number.isFinite(livePrice) && livePrice > 0 ? livePrice : lastBar.close;

  const yearAgoMs = nowMs - 365 * 86_400_000;
  const bars52w = bars.filter((b) => b.openTime >= yearAgoMs);
  const window52 = bars52w.length > 0 ? bars52w : bars;
  const high52w = Math.max(current, ...window52.map((b) => b.high));
  const low52w = Math.min(current, ...window52.map((b) => b.low));

  const ath = Math.max(current, ...bars.map((b) => b.high));
  const distFromAthPct = ath > 0 ? ((current - ath) / ath) * 100 : null;

  // 30-day annualized realized volatility from daily log returns
  let volatility30dPct: number | null = null;
  const volSlice = bars.slice(-31);
  if (volSlice.length >= 10) {
    const returns: number[] = [];
    for (let i = 1; i < volSlice.length; i++) {
      const prev = volSlice[i - 1].close;
      const cur = volSlice[i].close;
      if (prev > 0 && cur > 0) returns.push(Math.log(cur / prev));
    }
    if (returns.length >= 5) {
      const mean = returns.reduce((acc, v) => acc + v, 0) / returns.length;
      const variance = returns.reduce((acc, v) => acc + (v - mean) ** 2, 0) / (returns.length - 1);
      const annFactor = isCrypto ? 365 : 252;
      volatility30dPct = Math.sqrt(variance * annFactor) * 100;
    }
  }

  const yearStartMs = Date.UTC(new Date(nowMs).getUTCFullYear(), 0, 1);
  const day = 86_400_000;
  const prevClose1d = bars.length >= 2 ? bars[bars.length - 2].close : null;

  const performance: PeriodPerformance[] = [
    { id: "1D", pct: pctChange(current, prevClose1d) },
    { id: "1W", pct: pctChange(current, findCloseAtOrBefore(bars, nowMs - 7 * day)) },
    { id: "1M", pct: pctChange(current, findCloseAtOrBefore(bars, nowMs - 30 * day)) },
    { id: "3M", pct: pctChange(current, findCloseAtOrBefore(bars, nowMs - 90 * day)) },
    { id: "6M", pct: pctChange(current, findCloseAtOrBefore(bars, nowMs - 180 * day)) },
    { id: "YTD", pct: pctChange(current, findCloseAtOrBefore(bars, yearStartMs)) },
    { id: "1Y", pct: pctChange(current, findCloseAtOrBefore(bars, nowMs - 365 * day)) },
  ];

  return {
    high52w,
    low52w,
    ath,
    distFromAthPct,
    volatility30dPct,
    performance,
  };
}
