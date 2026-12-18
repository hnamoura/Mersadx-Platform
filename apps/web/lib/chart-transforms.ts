/**
 * MersadX price-driven chart transforms (Renko, Range, Line Break, Point & Figure).
 * Pure functions: output bar count may differ from input; each emitted brick gets a
 * unique, monotonic timestamp (source openTime + brick index in ms).
 */
import type { Kline } from "@mersadx/shared";

export function averageTrueRange(klines: Kline[], period = 14): number {
  if (klines.length === 0) return 0;
  const tail = klines.slice(-Math.max(2, period + 1));
  let sum = 0;
  let n = 0;
  for (let i = 0; i < tail.length; i++) {
    const k = tail[i];
    const pc = i > 0 ? tail[i - 1].close : k.open;
    sum += Math.max(k.high - k.low, Math.abs(k.high - pc), Math.abs(k.low - pc), 1e-9);
    n++;
  }
  return sum / Math.max(1, n);
}

export function defaultBoxSize(klines: Kline[], explicit = 0): number {
  if (explicit > 0) return explicit;
  if (klines.length === 0) return 1;
  const last = klines[klines.length - 1].close;
  return Math.max(last * 0.0015, averageTrueRange(klines));
}

function brick(src: Kline, seq: number, open: number, close: number, wickHigh?: number, wickLow?: number): Kline {
  return {
    ...src,
    openTime: src.openTime + seq,
    open,
    close,
    high: Math.max(open, close, wickHigh ?? -Infinity),
    low: Math.min(open, close, wickLow ?? Infinity),
  };
}

/** True Renko: close-driven fixed boxes, reversal needs 2 boxes. */
export function toRenko(klines: Kline[], boxSize = 0): Kline[] {
  if (klines.length === 0) return [];
  const box = defaultBoxSize(klines, boxSize);
  let edge = Math.round(klines[0].close / box) * box;
  let dir: 0 | 1 | -1 = 0;
  const out: Kline[] = [];
  for (const k of klines) {
    let seq = 0;
    for (let guard = 0; guard < 5000; guard++) {
      const c = k.close;
      if (dir >= 0 && c >= edge + box) {
        out.push(brick(k, seq++, edge, edge + box));
        edge += box;
        dir = 1;
      } else if (dir <= 0 && c <= edge - box) {
        out.push(brick(k, seq++, edge, edge - box));
        edge -= box;
        dir = -1;
      } else if (dir === 1 && c <= edge - 2 * box) {
        out.push(brick(k, seq++, edge - box, edge - 2 * box));
        edge -= 2 * box;
        dir = -1;
      } else if (dir === -1 && c >= edge + 2 * box) {
        out.push(brick(k, seq++, edge + box, edge + 2 * box));
        edge += 2 * box;
        dir = 1;
      } else break;
    }
  }
  return out;
}

/** True Range bars: every bar spans exactly `range`, driven by O→H/L→C price path. */
export function toRangeBars(klines: Kline[], range = 0): Kline[] {
  if (klines.length === 0) return [];
  const R = range > 0 ? range : defaultBoxSize(klines);
  const out: Kline[] = [];
  let open = klines[0].open;
  let hi = open;
  let lo = open;
  for (const k of klines) {
    const bull = k.close >= k.open;
    const path = bull ? [k.open, k.low, k.high, k.close] : [k.open, k.high, k.low, k.close];
    let seq = 0;
    for (const p of path) {
      for (let guard = 0; guard < 5000; guard++) {
        const nhi = Math.max(hi, p);
        const nlo = Math.min(lo, p);
        if (nhi - nlo < R) {
          hi = nhi;
          lo = nlo;
          break;
        }
        const up = p >= hi;
        const closeP = up ? nlo + R : nhi - R;
        const barLo = up ? nlo : closeP;
        const barHi = up ? closeP : nhi;
        out.push({ ...k, openTime: k.openTime + seq++, open, high: barHi, low: barLo, close: closeP });
        open = closeP;
        hi = closeP;
        lo = closeP;
        if (Math.abs(p - closeP) < R) {
          hi = Math.max(hi, p);
          lo = Math.min(lo, p);
          break;
        }
      }
    }
  }
  const last = klines[klines.length - 1];
  if (hi !== lo || out.length === 0) {
    out.push({ ...last, openTime: last.openTime + 999, open, high: hi, low: lo, close: last.close });
  }
  return out;
}

/** True N-line break (default 3): a new line only when close exceeds the prior line extreme. */
export function toLineBreak(klines: Kline[], lines = 3): Kline[] {
  if (klines.length === 0) return [];
  const out: Kline[] = [];
  const first = klines[0];
  let prevClose = first.close;
  for (let i = 1; i < klines.length; i++) {
    const k = klines[i];
    const last = out[out.length - 1];
    if (!last) {
      if (k.close === prevClose) continue;
      out.push(brick(k, 0, prevClose, k.close));
      continue;
    }
    const up = last.close >= last.open;
    const window = out.slice(-lines);
    const hi = Math.max(...window.map((b) => Math.max(b.open, b.close)));
    const lo = Math.min(...window.map((b) => Math.min(b.open, b.close)));
    if (up && k.close > last.close) out.push(brick(k, 0, last.close, k.close));
    else if (!up && k.close < last.close) out.push(brick(k, 0, last.close, k.close));
    else if (up && k.close < lo) out.push(brick(k, 0, last.open, k.close));
    else if (!up && k.close > hi) out.push(brick(k, 0, last.open, k.close));
  }
  return out.length ? out : [brick(first, 0, first.open, first.close)];
}

/** Point & Figure: high/low driven columns, one candle per box (X = up, O = down). */
export function toPointFigure(klines: Kline[], boxSize = 0, reversal = 3): Kline[] {
  if (klines.length === 0) return [];
  const box = defaultBoxSize(klines, boxSize);
  const out: Kline[] = [];
  let top = Math.floor(klines[0].close / box) * box;
  let dir: 0 | 1 | -1 = 0;
  for (const k of klines) {
    let seq = 0;
    for (let guard = 0; guard < 5000; guard++) {
      if (dir >= 0 && k.high >= top + box) {
        out.push(brick(k, seq++, top, top + box));
        top += box;
        dir = 1;
      } else if (dir <= 0 && k.low <= top - box) {
        out.push(brick(k, seq++, top, top - box));
        top -= box;
        dir = -1;
      } else if (dir === 1 && k.low <= top - reversal * box) {
        out.push(brick(k, seq++, top - box, top - 2 * box));
        top -= 2 * box;
        dir = -1;
      } else if (dir === -1 && k.high >= top + reversal * box) {
        out.push(brick(k, seq++, top + box, top + 2 * box));
        top += 2 * box;
        dir = 1;
      } else break;
    }
  }
  return out.length ? out : [{ ...klines[0], open: top, close: top, high: top, low: top }];
}

/** Volume-candle width factor in [0.35, 1.6] relative to the max volume in a window. */
export function volumeWidthFactor(volume: number, maxVolume: number): number {
  if (!(maxVolume > 0) || !(volume >= 0)) return 0.35;
  return 0.35 + 1.25 * Math.min(1, volume / maxVolume);
}
