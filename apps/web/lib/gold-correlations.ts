export type CorrelationWindow = 30 | 60 | 90;

export const CORRELATION_WINDOWS: CorrelationWindow[] = [30, 60, 90];

export const MIN_CORRELATION_OVERLAP = 10;

export interface GoldMapAssetDef {
  symbol: string;
  ticker: string;
  labelEn: string;
  labelAr: string;
  feed: "yahoo" | "binance";
}

export const GOLD_MAP_ASSETS: GoldMapAssetDef[] = [
  {
    symbol: "GC=F",
    ticker: "XAUUSD",
    labelEn: "Gold",
    labelAr: "الذهب",
    feed: "yahoo",
  },
  {
    symbol: "DX-Y.NYB",
    ticker: "DXY",
    labelEn: "US Dollar Index",
    labelAr: "مؤشر الدولار",
    feed: "yahoo",
  },
  {
    symbol: "^TNX",
    ticker: "US10Y",
    labelEn: "US 10Y Yield",
    labelAr: "عائد السندات 10 سنوات",
    feed: "yahoo",
  },
  {
    symbol: "BTCUSDT",
    ticker: "BTC",
    labelEn: "Bitcoin",
    labelAr: "بيتكوين",
    feed: "binance",
  },
  {
    symbol: "^GSPC",
    ticker: "SPX",
    labelEn: "S&P 500",
    labelAr: "إس آند بي 500",
    feed: "yahoo",
  },
  {
    symbol: "EURUSD=X",
    ticker: "EURUSD",
    labelEn: "EUR / USD",
    labelAr: "يورو / دولار",
    feed: "yahoo",
  },
  {
    symbol: "SI=F",
    ticker: "XAGUSD",
    labelEn: "Silver",
    labelAr: "الفضة",
    feed: "yahoo",
  },
];

export interface DailyClosePoint {
  timestamp: number; // epoch ms
  close: number;
}

export interface GoldRegimeSummary {
  dxyCorr: number | null;
  us10yCorr: number | null;
  btcCorr: number | null;
  spxCorr: number | null;
  eurusdCorr: number | null;
  silverCorr: number | null;
  goldPrice: number | null;
  silverPrice: number | null;
  goldSilverRatio: number | null;
  dxyRegimeTone: "strong-inverse" | "moderate-inverse" | "neutral" | "positive" | "insufficient";
  dxyRegimeEn: string;
  dxyRegimeAr: string;
  gsrLabelEn: string;
  gsrLabelAr: string;
}

export interface CorrelationMatrixResult {
  symbols: string[];
  window: CorrelationWindow;
  /** NxN matrix; diagonal is 1 (when series has data) or null; off-diagonal is null if aligned returns < MIN_CORRELATION_OVERLAP */
  matrix: Array<Array<number | null>>;
  /** Number of aligned return observations used for each cell */
  sampleCounts: number[][];
  regime: GoldRegimeSummary;
}

/**
 * Normalize daily bars into a map of UTC calendar date (YYYY-MM-DD) -> latest finite close > 0.
 */
export function normalizeDailyCloses(points: DailyClosePoint[]): Map<string, number> {
  const byDate = new Map<string, { ts: number; close: number }>();
  for (const pt of points) {
    if (
      !pt ||
      !Number.isFinite(pt.timestamp) ||
      pt.timestamp <= 0 ||
      !Number.isFinite(pt.close) ||
      pt.close <= 0
    ) {
      continue;
    }
    const dayKey = new Date(pt.timestamp).toISOString().slice(0, 10);
    const prev = byDate.get(dayKey);
    if (!prev || pt.timestamp >= prev.ts) {
      byDate.set(dayKey, { ts: pt.timestamp, close: pt.close });
    }
  }
  const out = new Map<string, number>();
  const sortedKeys = Array.from(byDate.keys()).sort();
  for (const key of sortedKeys) {
    out.set(key, byDate.get(key)!.close);
  }
  return out;
}

/**
 * Get the latest valid daily close price from a normalized UTC-day map.
 */
export function getLatestClose(byDate: Map<string, number>): number | null {
  let latestKey: string | null = null;
  for (const key of byDate.keys()) {
    if (latestKey === null || key > latestKey) latestKey = key;
  }
  return latestKey === null ? null : byDate.get(latestKey) ?? null;
}

/**
 * Compute Pearson correlation coefficient over equal-length numeric arrays.
 * Returns null if fewer than minOverlap pairs or variance is zero / non-finite.
 */
export function computePearsonCorrelation(
  xs: number[],
  ys: number[],
  minOverlap: number = MIN_CORRELATION_OVERLAP
): number | null {
  const n = Math.min(xs.length, ys.length);
  if (n < minOverlap) return null;

  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < n; i++) {
    sumX += xs[i];
    sumY += ys[i];
  }
  const meanX = sumX / n;
  const meanY = sumY / n;

  let num = 0;
  let varX = 0;
  let varY = 0;
  for (let i = 0; i < n; i++) {
    const dx = xs[i] - meanX;
    const dy = ys[i] - meanY;
    num += dx * dy;
    varX += dx * dx;
    varY += dy * dy;
  }

  const denom = Math.sqrt(varX * varY);
  if (!Number.isFinite(denom) || denom <= 1e-12) return null;

  const r = num / denom;
  if (!Number.isFinite(r)) return null;
  return Math.max(-1, Math.min(1, r));
}

/**
 * Pairwise inner-join two UTC-day close maps, compute percentage returns over
 * consecutive aligned trading dates, and return trailing `window` Pearson correlation.
 */
export function computePairwiseReturnCorrelation(
  seriesA: Map<string, number>,
  seriesB: Map<string, number>,
  window: CorrelationWindow,
  minOverlap: number = MIN_CORRELATION_OVERLAP
): { corr: number | null; sampleCount: number } {
  const alignedDates: string[] = [];
  for (const dateKey of seriesA.keys()) {
    if (seriesB.has(dateKey)) {
      alignedDates.push(dateKey);
    }
  }
  alignedDates.sort();

  if (alignedDates.length < 2) {
    return { corr: null, sampleCount: 0 };
  }

  const returnsA: number[] = [];
  const returnsB: number[] = [];
  for (let i = 1; i < alignedDates.length; i++) {
    const prevDate = alignedDates[i - 1];
    const currDate = alignedDates[i];
    const prevA = seriesA.get(prevDate)!;
    const currA = seriesA.get(currDate)!;
    const prevB = seriesB.get(prevDate)!;
    const currB = seriesB.get(currDate)!;
    if (prevA > 0 && prevB > 0) {
      returnsA.push((currA - prevA) / prevA);
      returnsB.push((currB - prevB) / prevB);
    }
  }

  const slicedA = returnsA.length > window ? returnsA.slice(returnsA.length - window) : returnsA;
  const slicedB = returnsB.length > window ? returnsB.slice(returnsB.length - window) : returnsB;
  const sampleCount = slicedA.length;

  if (sampleCount < minOverlap) {
    return { corr: null, sampleCount };
  }

  return {
    corr: computePearsonCorrelation(slicedA, slicedB, minOverlap),
    sampleCount,
  };
}

/**
 * Classify Gold vs DXY macro regime and Gold/Silver ratio zone deterministically.
 */
export function classifyGoldRegime(params: {
  dxyCorr: number | null;
  us10yCorr: number | null;
  btcCorr: number | null;
  spxCorr: number | null;
  eurusdCorr: number | null;
  silverCorr: number | null;
  goldPrice: number | null;
  silverPrice: number | null;
}): GoldRegimeSummary {
  const { dxyCorr, goldPrice, silverPrice } = params;

  let dxyRegimeTone: GoldRegimeSummary["dxyRegimeTone"] = "insufficient";
  let dxyRegimeEn = "Insufficient DXY Data";
  let dxyRegimeAr = "بيانات الدولار غير كافية";

  if (dxyCorr !== null && Number.isFinite(dxyCorr)) {
    if (dxyCorr <= -0.5) {
      dxyRegimeTone = "strong-inverse";
      dxyRegimeEn = "Strong Inverse DXY";
      dxyRegimeAr = "ارتباط عكسي قوي مع الدولار";
    } else if (dxyCorr <= -0.25) {
      dxyRegimeTone = "moderate-inverse";
      dxyRegimeEn = "Moderate Inverse DXY";
      dxyRegimeAr = "ارتباط عكسي متوسط مع الدولار";
    } else if (dxyCorr >= 0.35) {
      dxyRegimeTone = "positive";
      dxyRegimeEn = "Positive DXY Co-Movement";
      dxyRegimeAr = "حركة طردية مع الدولار";
    } else {
      dxyRegimeTone = "neutral";
      dxyRegimeEn = "Decoupled from DXY";
      dxyRegimeAr = "انفصال عن مؤشر الدولار";
    }
  }

  const goldSilverRatio =
    goldPrice !== null &&
    Number.isFinite(goldPrice) &&
    goldPrice > 0 &&
    silverPrice !== null &&
    Number.isFinite(silverPrice) &&
    silverPrice > 0
      ? goldPrice / silverPrice
      : null;

  let gsrLabelEn = "Insufficient XAG Data";
  let gsrLabelAr = "بيانات الفضة غير كافية";
  if (goldSilverRatio !== null) {
    if (goldSilverRatio > 80) {
      gsrLabelEn = "Silver Discounted (>80)";
      gsrLabelAr = "الفضة مقومة بأقل من الذهب (>80)";
    } else if (goldSilverRatio < 65) {
      gsrLabelEn = "Silver Leading (<65)";
      gsrLabelAr = "تفوق نسبي للفضة (<65)";
    } else {
      gsrLabelEn = "Historical Balance";
      gsrLabelAr = "توازن تاريخي";
    }
  }

  return {
    ...params,
    goldSilverRatio,
    dxyRegimeTone,
    dxyRegimeEn,
    dxyRegimeAr,
    gsrLabelEn,
    gsrLabelAr,
  };
}

/**
 * Compute full NxN rolling Pearson correlation matrix and Gold/Macro regime summary
 * strictly from real fetched daily candle series.
 */
export function computeGoldCorrelationMatrix(
  seriesBySymbol: Record<string, DailyClosePoint[]>,
  window: CorrelationWindow,
  symbols: string[] = GOLD_MAP_ASSETS.map((a) => a.symbol),
  minOverlap: number = MIN_CORRELATION_OVERLAP
): CorrelationMatrixResult {
  const normalizedMaps = symbols.map((sym) => normalizeDailyCloses(seriesBySymbol[sym] ?? []));
  const n = symbols.length;
  const matrix: Array<Array<number | null>> = Array.from({ length: n }, () =>
    Array<number | null>(n).fill(null)
  );
  const sampleCounts: number[][] = Array.from({ length: n }, () => Array<number>(n).fill(0));

  for (let i = 0; i < n; i++) {
    for (let j = i; j < n; j++) {
      if (i === j) {
        const len = normalizedMaps[i].size;
        matrix[i][j] = len > 0 ? 1 : null;
        sampleCounts[i][j] = Math.max(0, len - 1);
      } else {
        const { corr, sampleCount } = computePairwiseReturnCorrelation(
          normalizedMaps[i],
          normalizedMaps[j],
          window,
          minOverlap
        );
        matrix[i][j] = corr;
        matrix[j][i] = corr;
        sampleCounts[i][j] = sampleCount;
        sampleCounts[j][i] = sampleCount;
      }
    }
  }

  const indexOf = (sym: string) => symbols.indexOf(sym);
  const goldIdx = indexOf("GC=F");
  const getGoldCorr = (sym: string): number | null => {
    const targetIdx = indexOf(sym);
    if (goldIdx < 0 || targetIdx < 0) return null;
    return matrix[goldIdx][targetIdx];
  };

  const goldPrice = goldIdx >= 0 ? getLatestClose(normalizedMaps[goldIdx]) : null;
  const silverIdx = indexOf("SI=F");
  const silverPrice = silverIdx >= 0 ? getLatestClose(normalizedMaps[silverIdx]) : null;

  const regime = classifyGoldRegime({
    dxyCorr: getGoldCorr("DX-Y.NYB"),
    us10yCorr: getGoldCorr("^TNX"),
    btcCorr: getGoldCorr("BTCUSDT"),
    spxCorr: getGoldCorr("^GSPC"),
    eurusdCorr: getGoldCorr("EURUSD=X"),
    silverCorr: getGoldCorr("SI=F"),
    goldPrice,
    silverPrice,
  });

  return {
    symbols,
    window,
    matrix,
    sampleCounts,
    regime,
  };
}

/** Format a signed correlation value (`+0.62`, `-0.84`), or `—` when unavailable. */
export function formatSignedCorr(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  const rounded = Object.is(value, -0) ? 0 : value;
  const abs = Math.abs(rounded).toFixed(2);
  if (abs === "0.00") return "0.00";
  return rounded > 0 ? `+${abs}` : `-${abs}`;
}
