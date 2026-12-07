// Shared formatting, asset display metadata, and squarified treemap layout helpers.

export interface TreemapInput {
  area: number;
}

export interface TreemapRect<T extends TreemapInput = TreemapInput> {
  item: T;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Format an asset price accurately across BTC ($46,337.73), FX (1.08647), and micro-memecoins (PEPE 0.000000363). */
export function formatAssetPrice(price: number, symbol?: string): string {
  if (!Number.isFinite(price)) return "0.00";
  if (price === 0) return "0.00";
  const abs = Math.abs(price);
  const upper = (symbol ?? "").toUpperCase();
  const isForex = upper.endsWith("=X");

  if (abs >= 1000) {
    return price.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (abs >= 100) {
    return price.toFixed(2);
  }
  if (abs >= 1) {
    if (isForex) return price.toFixed(upper.includes("JPY") ? 3 : 5);
    return price.toFixed(abs >= 10 ? 2 : 4);
  }
  if (abs >= 0.01) {
    return price.toFixed(isForex ? 5 : 4);
  }
  const decimals = Math.min(10, Math.max(5, Math.ceil(-Math.log10(abs)) + 3));
  return price.toFixed(decimals).replace(/(\.\d{4,}?)0+$/, "$1");
}

/** Format USD notional volume or market cap compactly ($2.21B, $857.73M, $349.1K). */
export function formatCompactUsd(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return "$0";
  if (value >= 1e12) return `$${(value / 1e12).toFixed(2)}T`;
  if (value >= 1e9) return `$${(value / 1e9).toFixed(2)}B`;
  if (value >= 1e6) return `$${(value / 1e6).toFixed(2)}M`;
  if (value >= 1e3) return `$${(value / 1e3).toFixed(1)}K`;
  return `$${value.toFixed(0)}`;
}

/** Format signed percentage change cleanly with explicit + or - prefix (+1.22%, -0.18%). */
export function formatSignedPercent(pct: number): string {
  if (!Number.isFinite(pct)) return "0.00%";
  const rounded = Object.is(pct, -0) ? 0 : pct;
  const sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
  return `${sign}${Math.abs(rounded).toFixed(2)}%`;
}

function worstAspect(row: number[], shortSide: number): number {
  if (row.length === 0 || shortSide <= 0) return Infinity;
  let sum = 0;
  let minV = Infinity;
  let maxV = 0;
  for (const a of row) {
    sum += a;
    if (a < minV) minV = a;
    if (a > maxV) maxV = a;
  }
  if (sum <= 0 || minV <= 0) return Infinity;
  const s2 = shortSide * shortSide;
  const sum2 = sum * sum;
  return Math.max((s2 * maxV) / sum2, sum2 / (s2 * minV));
}

/**
 * Bruls-Huizing-van Wijk squarified treemap layout keeping tiles readable and well-proportioned.
 */
export function squarifyTreemap<T extends TreemapInput>(
  items: T[],
  x: number,
  y: number,
  w: number,
  h: number
): Array<TreemapRect<T>> {
  const valid = items
    .filter((it) => Number.isFinite(it.area) && it.area > 0)
    .sort((a, b) => b.area - a.area);
  if (valid.length === 0 || w <= 0 || h <= 0) return [];

  const totalArea = valid.reduce((s, it) => s + it.area, 0);
  if (totalArea <= 0) return [];

  const scale = (w * h) / totalArea;
  const scaled = valid.map((item) => ({ item, normArea: item.area * scale }));
  const result: Array<TreemapRect<T>> = [];

  let rx = x;
  let ry = y;
  let rw = w;
  let rh = h;
  let idx = 0;

  while (idx < scaled.length && rw > 0.5 && rh > 0.5) {
    const horizontalStrip = rw >= rh;
    const shortSide = Math.min(rw, rh);
    const rowItems: typeof scaled = [];
    const rowAreas: number[] = [];

    rowItems.push(scaled[idx]);
    rowAreas.push(scaled[idx].normArea);
    idx += 1;

    while (idx < scaled.length) {
      const next = scaled[idx];
      const currentWorst = worstAspect(rowAreas, shortSide);
      const candidateAreas = [...rowAreas, next.normArea];
      const nextWorst = worstAspect(candidateAreas, shortSide);
      if (nextWorst <= currentWorst) {
        rowItems.push(next);
        rowAreas.push(next.normArea);
        idx += 1;
      } else {
        break;
      }
    }

    const rowSum = rowAreas.reduce((s, v) => s + v, 0);
    if (horizontalStrip) {
      const stripW = rowSum / rh;
      let cy = ry;
      for (let i = 0; i < rowItems.length; i++) {
        const tileH = rowAreas[i] / stripW;
        result.push({ item: rowItems[i].item, x: rx, y: cy, w: stripW, h: tileH });
        cy += tileH;
      }
      rx += stripW;
      rw = Math.max(0, rw - stripW);
    } else {
      const stripH = rowSum / rw;
      let cx = rx;
      for (let i = 0; i < rowItems.length; i++) {
        const tileW = rowAreas[i] / stripH;
        result.push({ item: rowItems[i].item, x: cx, y: ry, w: tileW, h: stripH });
        cx += tileW;
      }
      ry += stripH;
      rh = Math.max(0, rh - stripH);
    }
  }

  return result;
}
