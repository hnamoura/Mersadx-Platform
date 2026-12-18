import type { SimpleBar } from "./elliott-engine";
import { formatAIPricePlain } from "./format";
import type { AIVolumeProfileAnalysis, AIVolumeProfileBin } from "./types";

function computeSegmentPoc(bars: SimpleBar[], numBins = 16): number | null {
  if (bars.length < 4) return null;
  let minLow = Infinity;
  let maxHigh = -Infinity;
  for (const b of bars) {
    if (b.low < minLow) minLow = b.low;
    if (b.high > maxHigh) maxHigh = b.high;
  }
  const span = maxHigh - minLow;
  if (span <= 1e-12) return bars[0].close;
  const binSize = span / numBins;
  const vols = new Array<number>(numBins).fill(0);
  for (const b of bars) {
    const v = Math.max(1, b.volume ?? 1);
    const typical = (b.high + b.low + b.close) / 3;
    const idx = Math.min(numBins - 1, Math.max(0, Math.floor((typical - minLow) / binSize)));
    vols[idx] += v;
  }
  let bestIdx = 0;
  for (let i = 1; i < numBins; i++) {
    if (vols[i] > vols[bestIdx]) bestIdx = i;
  }
  return minLow + (bestIdx + 0.5) * binSize;
}

/**
 * Local $0 Volume Profile / Auction Market Theory (AMT) engine:
 * Computes POC, Naked/Virgin POCs (nPOC), 70% Value Area (VAH / VAL),
 * High/Low Volume Nodes (HVN / LVN), and VWAP ±1σ / ±2σ bands.
 */
export function computeVolumeProfile(
  bars: SimpleBar[],
  symbol?: string,
  numBins = 24
): AIVolumeProfileAnalysis | null {
  const n = bars.length;
  if (n < 12) return null;

  let minLow = Infinity;
  let maxHigh = -Infinity;
  for (const b of bars) {
    if (b.low < minLow) minLow = b.low;
    if (b.high > maxHigh) maxHigh = b.high;
  }
  const span = maxHigh - minLow;
  if (span <= 1e-12) return null;

  const binSize = span / numBins;
  const binVols = new Array<number>(numBins).fill(0);

  let pvSum = 0;
  let vSum = 0;
  const typicals: number[] = [];
  const weights: number[] = [];

  for (const b of bars) {
    const vol = Math.max(1, b.volume ?? 1);
    const tp = (b.high + b.low + b.close) / 3;
    typicals.push(tp);
    weights.push(vol);
    pvSum += tp * vol;
    vSum += vol;

    const loBin = Math.max(0, Math.floor((b.low - minLow) / binSize));
    const hiBin = Math.min(numBins - 1, Math.floor((b.high - minLow) / binSize));
    const touched = Math.max(1, hiBin - loBin + 1);
    const sliceVol = vol / touched;
    for (let k = loBin; k <= hiBin; k++) {
      binVols[k] += sliceVol;
    }
  }

  const totalVol = binVols.reduce((a, b) => a + b, 0);
  let pocIdx = 0;
  for (let i = 1; i < numBins; i++) {
    if (binVols[i] > binVols[pocIdx]) pocIdx = i;
  }
  const poc = minLow + (pocIdx + 0.5) * binSize;

  // 70% Value Area expansion around POC
  const targetVaVol = totalVol * 0.7;
  let vaVol = binVols[pocIdx];
  let loIdx = pocIdx;
  let hiIdx = pocIdx;
  while (vaVol < targetVaVol && (loIdx > 0 || hiIdx < numBins - 1)) {
    const nextLo = loIdx > 0 ? binVols[loIdx - 1] : -1;
    const nextHi = hiIdx < numBins - 1 ? binVols[hiIdx + 1] : -1;
    if (nextHi >= nextLo && hiIdx < numBins - 1) {
      hiIdx++;
      vaVol += binVols[hiIdx];
    } else if (loIdx > 0) {
      loIdx--;
      vaVol += binVols[loIdx];
    } else {
      break;
    }
  }
  const val = minLow + loIdx * binSize;
  const vah = minLow + (hiIdx + 1) * binSize;

  // HVN / LVN classification
  const meanBinVol = totalVol / numBins;
  const hvns: number[] = [];
  const lvns: number[] = [];
  for (let i = 1; i < numBins - 1; i++) {
    const v = binVols[i];
    const mid = minLow + (i + 0.5) * binSize;
    if (i !== pocIdx && v >= binVols[i - 1] && v >= binVols[i + 1] && v > meanBinVol * 1.25) {
      hvns.push(mid);
    } else if (v <= binVols[i - 1] && v <= binVols[i + 1] && v < meanBinVol * 0.65) {
      lvns.push(mid);
    }
  }

  // Naked / Virgin POCs from prior sub-windows untouched by subsequent bars
  const npocs: number[] = [];
  const segCount = 3;
  const segLen = Math.floor(n / (segCount + 1));
  if (segLen >= 8) {
    for (let s = 0; s < segCount; s++) {
      const end = (s + 1) * segLen;
      const segPoc = computeSegmentPoc(bars.slice(s * segLen, end), 14);
      if (segPoc == null) continue;
      const touchedLater = bars.slice(end).some((b) => b.low <= segPoc && b.high >= segPoc);
      if (!touchedLater) {
        npocs.push(segPoc);
      }
    }
  }

  // VWAP & ±1σ / ±2σ bands
  const vwap = vSum > 0 ? pvSum / vSum : bars[n - 1].close;
  let varSum = 0;
  for (let i = 0; i < typicals.length; i++) {
    const diff = typicals[i] - vwap;
    varSum += weights[i] * diff * diff;
  }
  const stdev = Math.sqrt(varSum / Math.max(1, vSum));

  const bins: AIVolumeProfileBin[] = binVols.map((vol, i) => ({
    priceLow: minLow + i * binSize,
    priceHigh: minLow + (i + 1) * binSize,
    priceMid: minLow + (i + 0.5) * binSize,
    volume: vol,
    isValueArea: i >= loIdx && i <= hiIdx,
    isPoc: i === pocIdx,
  }));

  const lastClose = bars[n - 1].close;
  const pricePosition: AIVolumeProfileAnalysis["pricePosition"] =
    lastClose > vah ? "above_vah" : lastClose < val ? "below_val" : "inside_va";
  const direction: "bullish" | "bearish" | "neutral" =
    lastClose > poc && lastClose >= vwap
      ? "bullish"
      : lastClose < poc && lastClose <= vwap
        ? "bearish"
        : "neutral";

  return {
    poc,
    npocs: npocs.slice(0, 3),
    vah,
    val,
    hvns: hvns.slice(0, 3),
    lvns: lvns.slice(0, 3),
    vwap,
    vwapUpper1: vwap + stdev,
    vwapLower1: Math.max(1e-9, vwap - stdev),
    vwapUpper2: vwap + stdev * 2,
    vwapLower2: Math.max(1e-9, vwap - stdev * 2),
    bins,
    timeStart: bars[0].timestamp,
    timeEnd: bars[n - 1].timestamp,
    pricePosition,
    direction,
    confidence: npocs.length > 0 ? 78 : 72,
    summaryEn: `Volume Profile (AMT): POC ${formatAIPricePlain(poc, symbol)} | VA ${formatAIPricePlain(val, symbol)}–${formatAIPricePlain(vah, symbol)} | VWAP ${formatAIPricePlain(vwap, symbol)}${npocs.length ? ` | ${npocs.length} nPOC` : ""}.`,
    summaryAr: `بروفايل الحجم (AMT): نقطة التحكم POC عند ${formatAIPricePlain(poc, symbol)}، منطقة القيمة ${formatAIPricePlain(val, symbol)}–${formatAIPricePlain(vah, symbol)}، وVWAP عند ${formatAIPricePlain(vwap, symbol)}${npocs.length ? ` مع ${npocs.length} nPOC عذراء` : ""}.`,
  };
}
