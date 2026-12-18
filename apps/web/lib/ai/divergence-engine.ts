import {
  computeRSISeries,
  extractZigZagPivots,
  type SimpleBar,
} from "./elliott-engine";
import { computeMACDSeries } from "./harmonic-engine";
import type { AIDivergenceSignal } from "./types";

function computeOBVSeries(bars: SimpleBar[]): number[] {
  const out = new Array<number>(bars.length).fill(0);
  for (let i = 1; i < bars.length; i++) {
    const vol = bars[i].volume ?? 1;
    if (bars[i].close > bars[i - 1].close) out[i] = out[i - 1] + vol;
    else if (bars[i].close < bars[i - 1].close) out[i] = out[i - 1] - vol;
    else out[i] = out[i - 1];
  }
  return out;
}

function computeStochKSeries(bars: SimpleBar[], period = 14, smooth = 3): number[] {
  const n = bars.length;
  const rawK = new Array<number>(n).fill(50);
  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - period + 1);
    let hi = -Infinity;
    let lo = Infinity;
    for (let j = start; j <= i; j++) {
      if (bars[j].high > hi) hi = bars[j].high;
      if (bars[j].low < lo) lo = bars[j].low;
    }
    const span = hi - lo;
    rawK[i] = span > 1e-12 ? ((bars[i].close - lo) / span) * 100 : 50;
  }
  if (smooth <= 1) return rawK;
  return rawK.map((_, i) => {
    const start = Math.max(0, i - smooth + 1);
    let s = 0;
    for (let j = start; j <= i; j++) s += rawK[j];
    return s / (i - start + 1);
  });
}

function localExtremum(series: number[], idx: number, kind: "high" | "low", radius = 2): number {
  const start = Math.max(0, idx - radius);
  const end = Math.min(series.length - 1, idx + radius);
  let best = series[idx] ?? 0;
  for (let i = start; i <= end; i++) {
    if (kind === "high") best = Math.max(best, series[i]);
    else best = Math.min(best, series[i]);
  }
  return best;
}

/**
 * Local $0 Divergence Scanner across RSI(14), MACD Histogram(12,26,9), OBV, and Stochastic(14,3):
 * Detects both Regular (reversal) and Hidden (continuation) bullish/bearish divergences
 * with exact price/oscillator pivot coordinates for chart rendering.
 */
export function detectDivergences(
  bars: SimpleBar[],
  _symbol?: string
): AIDivergenceSignal[] {
  const n = bars.length;
  if (n < 28) return [];

  const pivots = extractZigZagPivots(bars, 1.25);
  const highs = pivots.filter((p) => p.kind === "high");
  const lows = pivots.filter((p) => p.kind === "low");

  const rsi = computeRSISeries(bars, 14);
  const { histogram: macdHist } = computeMACDSeries(bars, 12, 26, 9);
  const obv = computeOBVSeries(bars);
  const stoch = computeStochKSeries(bars, 14, 3);

  const oscillators: Array<{
    key: AIDivergenceSignal["indicator"];
    series: number[];
    minDelta: number;
  }> = [
    { key: "RSI", series: rsi, minDelta: 2.0 },
    { key: "MACD", series: macdHist, minDelta: 1e-6 },
    { key: "OBV", series: obv, minDelta: 1e-6 },
    { key: "Stoch", series: stoch, minDelta: 3.5 },
  ];

  const signals: AIDivergenceSignal[] = [];

  const scanPairs = (
    pts: typeof lows,
    kind: "high" | "low"
  ) => {
    if (pts.length < 2) return;
    // Compare recent pairs of same-kind pivots
    const startIdx = Math.max(0, pts.length - 4);
    for (let a = startIdx; a < pts.length - 1; a++) {
      for (let b = a + 1; b < pts.length; b++) {
        const p1 = pts[a];
        const p2 = pts[b];
        if (p2.barIndex - p1.barIndex < 4) continue;
        const priceDiffPct = Math.abs(p2.price - p1.price) / Math.max(1e-9, p1.price);
        if (priceDiffPct < 0.002) continue;

        for (const osc of oscillators) {
          const v1 = localExtremum(osc.series, p1.barIndex, kind);
          const v2 = localExtremum(osc.series, p2.barIndex, kind);
          if (!Number.isFinite(v1) || !Number.isFinite(v2)) continue;
          const oscDelta = Math.abs(v2 - v1);
          const relThreshold =
            osc.key === "OBV"
              ? Math.max(1, Math.abs(v1) * 0.01)
              : osc.key === "MACD"
                ? Math.max(1e-6, Math.abs(v1) * 0.08)
                : osc.minDelta;
          if (oscDelta < relThreshold) continue;

          if (kind === "low") {
            // Regular Bullish: Price Lower Low, Oscillator Higher Low
            if (p2.price < p1.price && v2 > v1) {
              signals.push({
                id: `div-${osc.key.toLowerCase()}-reg-bull-${p1.barIndex}-${p2.barIndex}`,
                indicator: osc.key,
                kind: "regular",
                direction: "bullish",
                confidence: Math.min(90, 68 + Math.round(Math.min(18, priceDiffPct * 400))),
                p1: { price: p1.price, oscValue: Number(v1.toFixed(2)), timestamp: p1.timestamp, barIndex: p1.barIndex },
                p2: { price: p2.price, oscValue: Number(v2.toFixed(2)), timestamp: p2.timestamp, barIndex: p2.barIndex },
                summaryEn: `Regular Bullish ${osc.key} Divergence (LL price vs HL ${osc.key}).`,
                summaryAr: `دايفرجنس ${osc.key} صاعد كلاسيكي (قاع سعر أدنى مقابل قاع مؤشر أعلى).`,
              });
            }
            // Hidden Bullish: Price Higher Low, Oscillator Lower Low
            else if (p2.price > p1.price && v2 < v1) {
              signals.push({
                id: `div-${osc.key.toLowerCase()}-hid-bull-${p1.barIndex}-${p2.barIndex}`,
                indicator: osc.key,
                kind: "hidden",
                direction: "bullish",
                confidence: Math.min(86, 65 + Math.round(Math.min(16, priceDiffPct * 350))),
                p1: { price: p1.price, oscValue: Number(v1.toFixed(2)), timestamp: p1.timestamp, barIndex: p1.barIndex },
                p2: { price: p2.price, oscValue: Number(v2.toFixed(2)), timestamp: p2.timestamp, barIndex: p2.barIndex },
                summaryEn: `Hidden Bullish ${osc.key} Divergence (HL price vs LL ${osc.key}).`,
                summaryAr: `دايفرجنس ${osc.key} صاعد خفي (قاع سعر أعلى مقابل قاع مؤشر أدنى).`,
              });
            }
          } else {
            // Regular Bearish: Price Higher High, Oscillator Lower High
            if (p2.price > p1.price && v2 < v1) {
              signals.push({
                id: `div-${osc.key.toLowerCase()}-reg-bear-${p1.barIndex}-${p2.barIndex}`,
                indicator: osc.key,
                kind: "regular",
                direction: "bearish",
                confidence: Math.min(90, 68 + Math.round(Math.min(18, priceDiffPct * 400))),
                p1: { price: p1.price, oscValue: Number(v1.toFixed(2)), timestamp: p1.timestamp, barIndex: p1.barIndex },
                p2: { price: p2.price, oscValue: Number(v2.toFixed(2)), timestamp: p2.timestamp, barIndex: p2.barIndex },
                summaryEn: `Regular Bearish ${osc.key} Divergence (HH price vs LH ${osc.key}).`,
                summaryAr: `دايفرجنس ${osc.key} هابط كلاسيكي (قمة سعر أعلى مقابل قمة مؤشر أدنى).`,
              });
            }
            // Hidden Bearish: Price Lower High, Oscillator Higher High
            else if (p2.price < p1.price && v2 > v1) {
              signals.push({
                id: `div-${osc.key.toLowerCase()}-hid-bear-${p1.barIndex}-${p2.barIndex}`,
                indicator: osc.key,
                kind: "hidden",
                direction: "bearish",
                confidence: Math.min(86, 65 + Math.round(Math.min(16, priceDiffPct * 350))),
                p1: { price: p1.price, oscValue: Number(v1.toFixed(2)), timestamp: p1.timestamp, barIndex: p1.barIndex },
                p2: { price: p2.price, oscValue: Number(v2.toFixed(2)), timestamp: p2.timestamp, barIndex: p2.barIndex },
                summaryEn: `Hidden Bearish ${osc.key} Divergence (LH price vs HH ${osc.key}).`,
                summaryAr: `دايفرجنس ${osc.key} هابط خفي (قمة سعر أدنى مقابل قمة مؤشر أعلى).`,
              });
            }
          }
        }
      }
    }
  };

  scanPairs(lows, "low");
  scanPairs(highs, "high");

  // Keep highest-confidence most-recent signal per (indicator, direction)
  const dedup = new Map<string, AIDivergenceSignal>();
  signals.sort((a, b) => b.p2.barIndex - a.p2.barIndex || b.confidence - a.confidence);
  for (const s of signals) {
    const key = `${s.indicator}-${s.direction}`;
    if (!dedup.has(key)) dedup.set(key, s);
  }
  return Array.from(dedup.values()).slice(0, 6);
}
