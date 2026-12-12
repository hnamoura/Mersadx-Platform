/**
 * Adaptive symbol-aware price formatting for AI levels, Elliott counts,
 * Forex pairs (e.g. EURUSD=X), and micro-cap tokens (e.g. PEPE).
 */

export function getAIPricePrecision(price: number, symbol?: string): number {
  if (!Number.isFinite(price) || price === 0) return 2;
  const abs = Math.abs(price);
  const upper = (symbol ?? "").toUpperCase();
  const isForex = upper.endsWith("=X");

  if (abs >= 100) {
    return isForex && upper.includes("JPY") ? 3 : 2;
  }
  if (abs >= 1) {
    if (isForex) return upper.includes("JPY") ? 3 : 5;
    return 4;
  }
  if (abs >= 0.01) {
    return 5;
  }
  return 8;
}

export function formatAIPrice(price: number, symbol?: string): string {
  if (!Number.isFinite(price)) return "0.00";
  const precision = getAIPricePrecision(price, symbol);
  if (Math.abs(price) >= 1000) {
    return price.toLocaleString("en-US", {
      minimumFractionDigits: precision,
      maximumFractionDigits: precision,
    });
  }
  if (precision >= 8) {
    // Keep meaningful precision while trimming distant trailing zeros beyond 6 decimals if desired, or exact up to 8
    return price.toFixed(8).replace(/(\.\d{4,}?)0+$/, "$1");
  }
  return price.toFixed(precision);
}

export function formatAIPricePlain(price: number, symbol?: string): string {
  if (!Number.isFinite(price)) return "0.00";
  const precision = getAIPricePrecision(price, symbol);
  if (precision >= 8) {
    return price.toFixed(8).replace(/(\.\d{4,}?)0+$/, "$1");
  }
  return price.toFixed(precision);
}

export function roundAIPrice(price: number, symbol?: string): number {
  if (!Number.isFinite(price)) return 0;
  const precision = getAIPricePrecision(price, symbol);
  return Number(price.toFixed(precision));
}

/**
 * Resolve pixel-space Y collisions for right-edge/canvas price labels so tags
 * always remain at least `minGapPx` pixels apart vertically.
 * Returns a map of `id -> deltaY` pixel offsets.
 */
export function solvePixelYCollisions(
  items: Array<{ id: string; y: number }>,
  minGapPx = 18
): Record<string, number> {
  const valid = items.filter((it) => Number.isFinite(it.y));
  const offsets: Record<string, number> = {};
  if (valid.length === 0) return offsets;
  if (valid.length === 1) {
    offsets[valid[0].id] = 0;
    return offsets;
  }

  const sorted = [...valid].sort((a, b) => a.y - b.y);
  const placed = new Array<number>(sorted.length);
  placed[0] = sorted[0].y;
  for (let i = 1; i < sorted.length; i++) {
    placed[i] = Math.max(sorted[i].y, placed[i - 1] + minGapPx);
  }

  // Gently recenter contiguous pushed clusters around their original centroid without violating previous clusters
  let start = 0;
  while (start < sorted.length) {
    let end = start;
    while (end + 1 < sorted.length && placed[end + 1] - placed[end] <= minGapPx + 0.01) {
      end += 1;
    }
    if (end > start) {
      let origSum = 0;
      let placedSum = 0;
      for (let k = start; k <= end; k++) {
        origSum += sorted[k].y;
        placedSum += placed[k];
      }
      const desiredShift = (origSum - placedSum) / (end - start + 1);
      const minAllowed = start === 0 ? -Infinity : placed[start - 1] + minGapPx - placed[start];
      const shift = Math.max(minAllowed, Math.min(0, desiredShift));
      for (let k = start; k <= end; k++) {
        placed[k] += shift;
      }
    }
    start = end + 1;
  }

  for (let i = 0; i < sorted.length; i++) {
    offsets[sorted[i].id] = Math.round(placed[i] - sorted[i].y);
  }
  return offsets;
}
