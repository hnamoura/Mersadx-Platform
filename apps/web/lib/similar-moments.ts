export interface SimilarMomentBar {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export interface SimilarMomentMatch {
  startIndex: number;
  endIndex: number;
  startTime: number;
  endTime: number;
  similarityPct: number;
  forwardReturn5Pct: number;
  forwardReturn12Pct: number;
  projectedPctPath: number[];
}

function pearsonCorrelation(a: number[], b: number[]): number {
  const n = Math.min(a.length, b.length);
  if (n < 4) return 0;
  let sumA = 0;
  let sumB = 0;
  for (let i = 0; i < n; i++) {
    sumA += a[i];
    sumB += b[i];
  }
  const meanA = sumA / n;
  const meanB = sumB / n;
  let num = 0;
  let denA = 0;
  let denB = 0;
  for (let i = 0; i < n; i++) {
    const da = a[i] - meanA;
    const db = b[i] - meanB;
    num += da * db;
    denA += da * da;
    denB += db * db;
  }
  const den = Math.sqrt(denA * denB);
  return den > 0 ? num / den : 0;
}

/**
 * Scan historical candle series to find past stretches shaped most similarly to the latest `windowSize` bars.
 * Returns ranked non-overlapping matches with forward +5 and +12 bar percentage outcome projections.
 */
export function findSimilarMoments(
  bars: SimilarMomentBar[],
  windowSize = 20,
  topK = 3
): SimilarMomentMatch[] {
  if (!Array.isArray(bars) || bars.length < windowSize * 2 + 12) return [];

  const targetStart = bars.length - windowSize;
  const targetCloses = bars.slice(targetStart).map((b) => b.close);
  const baseTarget = targetCloses[0] || 1;
  const targetNorm = targetCloses.map((c) => (c - baseTarget) / baseTarget);

  const candidates: SimilarMomentMatch[] = [];
  const maxScanEnd = targetStart - 12;

  for (let start = 0; start <= maxScanEnd - windowSize; start++) {
    const win = bars.slice(start, start + windowSize);
    const base = win[0]?.close || 1;
    const winNorm = win.map((b) => (b.close - base) / base);
    const corr = pearsonCorrelation(targetNorm, winNorm);
    if (corr < 0.45) continue;

    const endIdx = start + windowSize - 1;
    const endClose = bars[endIdx]?.close || 1;
    const fwd5 = bars[Math.min(bars.length - 1, endIdx + 5)]?.close ?? endClose;
    const fwd12 = bars[Math.min(bars.length - 1, endIdx + 12)]?.close ?? fwd5;

    const projectedPctPath: number[] = [];
    for (let s = 1; s <= 12; s++) {
      const fBar = bars[Math.min(targetStart - 1, endIdx + s)];
      if (fBar && endClose > 0) {
        projectedPctPath.push(((fBar.close - endClose) / endClose) * 100);
      }
    }

    candidates.push({
      startIndex: start,
      endIndex: endIdx,
      startTime: win[0].time,
      endTime: bars[endIdx].time,
      similarityPct: Math.min(99.9, Math.max(0, corr * 100)),
      forwardReturn5Pct: ((fwd5 - endClose) / endClose) * 100,
      forwardReturn12Pct: ((fwd12 - endClose) / endClose) * 100,
      projectedPctPath,
    });
  }

  candidates.sort((a, b) => b.similarityPct - a.similarityPct);
  const picked: SimilarMomentMatch[] = [];
  for (const c of candidates) {
    const overlaps = picked.some(
      (p) => Math.abs(p.startIndex - c.startIndex) < Math.floor(windowSize * 0.75)
    );
    if (!overlaps) {
      picked.push(c);
      if (picked.length >= topK) break;
    }
  }
  return picked;
}
