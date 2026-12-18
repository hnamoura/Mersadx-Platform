import {
  computeATRSeries,
  extractZigZagPivots,
  medianBarStepMs,
  type SimpleBar,
} from "./elliott-engine";
import type { AIChartPattern, AIChartPatternPoint } from "./types";

function toPt(
  label: string | undefined,
  barIndex: number,
  timestamp: number,
  price: number
): AIChartPatternPoint {
  return { label, barIndex, timestamp, price };
}

/**
 * Expanded $0 Classical Chart Patterns engine:
 * Detects Head & Shoulders / Inv. H&S, Triple Top/Bottom, Double Top/Bottom,
 * Bull/Bear Flags & Pennants, Cup & Handle, Rounding Top/Bottom, Broadening Wedge,
 * Rising/Falling Wedges, and Symmetrical/Ascending/Descending Triangles —
 * complete with chart plot geometry, necklines, and measured-move targets.
 */
export function detectClassicalPatterns(bars: SimpleBar[]): AIChartPattern[] {
  const n = bars.length;
  if (n < 20) return [];

  const stepMs = medianBarStepMs(bars);
  const lastBar = bars[n - 1];
  const targetTime = lastBar.timestamp + stepMs * 8;
  const atr = computeATRSeries(bars, 14);
  const curAtr = atr[n - 1] || lastBar.close * 0.01;
  const pivots = extractZigZagPivots(bars, 1.35);
  const highs = pivots.filter((p) => p.kind === "high");
  const lows = pivots.filter((p) => p.kind === "low");

  const patterns: AIChartPattern[] = [];

  // 1. Head & Shoulders (Bearish)
  if (highs.length >= 3 && lows.length >= 2) {
    const ls = highs[highs.length - 3];
    const head = highs[highs.length - 2];
    const rs = highs[highs.length - 1];
    const t1 = lows.find((l) => l.barIndex > ls.barIndex && l.barIndex < head.barIndex);
    const t2 = lows.find((l) => l.barIndex > head.barIndex && l.barIndex < rs.barIndex);
    if (
      t1 &&
      t2 &&
      head.price > ls.price * 1.004 &&
      head.price > rs.price * 1.004
    ) {
      const shoulderDiffPct = Math.abs(ls.price - rs.price) / Math.max(1e-9, ls.price);
      if (shoulderDiffPct <= 0.045) {
        const neckPrice = (t1.price + t2.price) / 2;
        const height = Math.max(curAtr, head.price - neckPrice);
        const completed = lastBar.close <= neckPrice * 1.005;
        patterns.push({
          id: `pat-hs-${head.barIndex}`,
          name: "Head & Shoulders",
          nameAr: "رأس وكتفين",
          bias: "bearish",
          confidence: Math.min(92, Math.round(74 + (1 - shoulderDiffPct / 0.045) * 14 + (completed ? 4 : 0))),
          necklinePrice: neckPrice,
          targetPrice: Math.max(1e-6, neckPrice - height),
          targetTime,
          status: completed ? "completed" : "forming",
          points: [
            toPt("LS", ls.barIndex, ls.timestamp, ls.price),
            toPt("N1", t1.barIndex, t1.timestamp, t1.price),
            toPt("H", head.barIndex, head.timestamp, head.price),
            toPt("N2", t2.barIndex, t2.timestamp, t2.price),
            toPt("RS", rs.barIndex, rs.timestamp, rs.price),
          ],
          necklineLine: [
            toPt("Neck", t1.barIndex, t1.timestamp, t1.price),
            toPt("Neck", lastBar.timestamp > t2.timestamp ? n - 1 : t2.barIndex, Math.max(t2.timestamp, lastBar.timestamp), t2.price),
          ],
        });
      }
    }
  }

  // 2. Inverse Head & Shoulders (Bullish)
  if (lows.length >= 3 && highs.length >= 2) {
    const ls = lows[lows.length - 3];
    const head = lows[lows.length - 2];
    const rs = lows[lows.length - 1];
    const p1 = highs.find((h) => h.barIndex > ls.barIndex && h.barIndex < head.barIndex);
    const p2 = highs.find((h) => h.barIndex > head.barIndex && h.barIndex < rs.barIndex);
    if (
      p1 &&
      p2 &&
      head.price < ls.price * 0.996 &&
      head.price < rs.price * 0.996
    ) {
      const shoulderDiffPct = Math.abs(ls.price - rs.price) / Math.max(1e-9, ls.price);
      if (shoulderDiffPct <= 0.045) {
        const neckPrice = (p1.price + p2.price) / 2;
        const height = Math.max(curAtr, neckPrice - head.price);
        const completed = lastBar.close >= neckPrice * 0.995;
        patterns.push({
          id: `pat-ihs-${head.barIndex}`,
          name: "Inverse Head & Shoulders",
          nameAr: "رأس وكتفين مقلوب",
          bias: "bullish",
          confidence: Math.min(92, Math.round(74 + (1 - shoulderDiffPct / 0.045) * 14 + (completed ? 4 : 0))),
          necklinePrice: neckPrice,
          targetPrice: neckPrice + height,
          targetTime,
          status: completed ? "completed" : "forming",
          points: [
            toPt("LS", ls.barIndex, ls.timestamp, ls.price),
            toPt("N1", p1.barIndex, p1.timestamp, p1.price),
            toPt("H", head.barIndex, head.timestamp, head.price),
            toPt("N2", p2.barIndex, p2.timestamp, p2.price),
            toPt("RS", rs.barIndex, rs.timestamp, rs.price),
          ],
          necklineLine: [
            toPt("Neck", p1.barIndex, p1.timestamp, p1.price),
            toPt("Neck", n - 1, Math.max(p2.timestamp, lastBar.timestamp), p2.price),
          ],
        });
      }
    }
  }

  // 3. Triple Top & Triple Bottom
  if (highs.length >= 3 && lows.length >= 2) {
    const h1 = highs[highs.length - 3];
    const h2 = highs[highs.length - 2];
    const h3 = highs[highs.length - 1];
    const maxH = Math.max(h1.price, h2.price, h3.price);
    const minH = Math.min(h1.price, h2.price, h3.price);
    const spreadPct = (maxH - minH) / Math.max(1e-9, maxH);
    const t1 = lows.find((l) => l.barIndex > h1.barIndex && l.barIndex < h2.barIndex);
    const t2 = lows.find((l) => l.barIndex > h2.barIndex && l.barIndex < h3.barIndex);
    if (t1 && t2 && spreadPct <= 0.018 && h3.barIndex - h1.barIndex >= 8) {
      const neck = Math.min(t1.price, t2.price);
      const avgTop = (h1.price + h2.price + h3.price) / 3;
      patterns.push({
        id: `pat-tt-${h3.barIndex}`,
        name: "Triple Top",
        nameAr: "قمة ثلاثية",
        bias: "bearish",
        confidence: spreadPct <= 0.008 ? 82 : 73,
        necklinePrice: neck,
        targetPrice: Math.max(1e-6, neck - (avgTop - neck)),
        targetTime,
        status: lastBar.close <= neck ? "completed" : "forming",
        points: [
          toPt("T1", h1.barIndex, h1.timestamp, h1.price),
          toPt("V1", t1.barIndex, t1.timestamp, t1.price),
          toPt("T2", h2.barIndex, h2.timestamp, h2.price),
          toPt("V2", t2.barIndex, t2.timestamp, t2.price),
          toPt("T3", h3.barIndex, h3.timestamp, h3.price),
        ],
        upperTrendline: [toPt(undefined, h1.barIndex, h1.timestamp, h1.price), toPt(undefined, h3.barIndex, h3.timestamp, h3.price)],
        necklineLine: [toPt(undefined, t1.barIndex, t1.timestamp, neck), toPt(undefined, n - 1, lastBar.timestamp, neck)],
      });
    }
  }

  if (lows.length >= 3 && highs.length >= 2) {
    const l1 = lows[lows.length - 3];
    const l2 = lows[lows.length - 2];
    const l3 = lows[lows.length - 1];
    const maxL = Math.max(l1.price, l2.price, l3.price);
    const minL = Math.min(l1.price, l2.price, l3.price);
    const spreadPct = (maxL - minL) / Math.max(1e-9, minL);
    const p1 = highs.find((h) => h.barIndex > l1.barIndex && h.barIndex < l2.barIndex);
    const p2 = highs.find((h) => h.barIndex > l2.barIndex && h.barIndex < l3.barIndex);
    if (p1 && p2 && spreadPct <= 0.018 && l3.barIndex - l1.barIndex >= 8) {
      const neck = Math.max(p1.price, p2.price);
      const avgBot = (l1.price + l2.price + l3.price) / 3;
      patterns.push({
        id: `pat-tb-${l3.barIndex}`,
        name: "Triple Bottom",
        nameAr: "قاع ثلاثي",
        bias: "bullish",
        confidence: spreadPct <= 0.008 ? 82 : 73,
        necklinePrice: neck,
        targetPrice: neck + (neck - avgBot),
        targetTime,
        status: lastBar.close >= neck ? "completed" : "forming",
        points: [
          toPt("B1", l1.barIndex, l1.timestamp, l1.price),
          toPt("P1", p1.barIndex, p1.timestamp, p1.price),
          toPt("B2", l2.barIndex, l2.timestamp, l2.price),
          toPt("P2", p2.barIndex, p2.timestamp, p2.price),
          toPt("B3", l3.barIndex, l3.timestamp, l3.price),
        ],
        lowerTrendline: [toPt(undefined, l1.barIndex, l1.timestamp, l1.price), toPt(undefined, l3.barIndex, l3.timestamp, l3.price)],
        necklineLine: [toPt(undefined, p1.barIndex, p1.timestamp, neck), toPt(undefined, n - 1, lastBar.timestamp, neck)],
      });
    }
  }

  // 4. Double Top & Double Bottom
  if (highs.length >= 2 && lows.length >= 1) {
    const h1 = highs[highs.length - 2];
    const h2 = highs[highs.length - 1];
    const midLow = lows
      .filter((l) => l.barIndex > h1.barIndex && l.barIndex < h2.barIndex)
      .sort((a, b) => a.price - b.price)[0];
    const diffPct = Math.abs(h2.price - h1.price) / Math.max(1e-9, h1.price);
    if (midLow && diffPct <= 0.014 && h2.barIndex - h1.barIndex >= 4) {
      const avgTop = (h1.price + h2.price) / 2;
      patterns.push({
        id: `pat-dt-${h2.barIndex}`,
        name: "Double Top",
        nameAr: "قمة مزدوجة",
        bias: "bearish",
        confidence: diffPct <= 0.005 ? 78 : 68,
        necklinePrice: midLow.price,
        targetPrice: Math.max(1e-6, midLow.price - (avgTop - midLow.price)),
        targetTime,
        status: lastBar.close <= midLow.price ? "completed" : "forming",
        points: [
          toPt("T1", h1.barIndex, h1.timestamp, h1.price),
          toPt("Neck", midLow.barIndex, midLow.timestamp, midLow.price),
          toPt("T2", h2.barIndex, h2.timestamp, h2.price),
        ],
        necklineLine: [
          toPt(undefined, midLow.barIndex, midLow.timestamp, midLow.price),
          toPt(undefined, n - 1, lastBar.timestamp, midLow.price),
        ],
      });
    }
  }

  if (lows.length >= 2 && highs.length >= 1) {
    const l1 = lows[lows.length - 2];
    const l2 = lows[lows.length - 1];
    const midHigh = highs
      .filter((h) => h.barIndex > l1.barIndex && h.barIndex < l2.barIndex)
      .sort((a, b) => b.price - a.price)[0];
    const diffPct = Math.abs(l2.price - l1.price) / Math.max(1e-9, l1.price);
    if (midHigh && diffPct <= 0.014 && l2.barIndex - l1.barIndex >= 4) {
      const avgBot = (l1.price + l2.price) / 2;
      patterns.push({
        id: `pat-db-${l2.barIndex}`,
        name: "Double Bottom",
        nameAr: "قاع مزدوج",
        bias: "bullish",
        confidence: diffPct <= 0.005 ? 78 : 68,
        necklinePrice: midHigh.price,
        targetPrice: midHigh.price + (midHigh.price - avgBot),
        targetTime,
        status: lastBar.close >= midHigh.price ? "completed" : "forming",
        points: [
          toPt("B1", l1.barIndex, l1.timestamp, l1.price),
          toPt("Neck", midHigh.barIndex, midHigh.timestamp, midHigh.price),
          toPt("B2", l2.barIndex, l2.timestamp, l2.price),
        ],
        necklineLine: [
          toPt(undefined, midHigh.barIndex, midHigh.timestamp, midHigh.price),
          toPt(undefined, n - 1, lastBar.timestamp, midHigh.price),
        ],
      });
    }
  }

  // 5. Bull/Bear Flags & Pennants (evaluate candidate widths & pick strongest flagpole + cleanest consolidation)
  let bestFlagCandidate: { score: number; pattern: AIChartPattern } | null = null;
  for (const consLen of [6, 9, 12, 16]) {
    const poleLen = Math.min(12, Math.max(5, Math.floor(consLen * 0.85)));
    if (n < consLen + poleLen + 3) continue;
    const consStart = n - consLen;
    const poleStart = consStart - poleLen;
    const poleSlice = bars.slice(poleStart, consStart + 1);
    const poleLow = Math.min(...poleSlice.map((b) => b.low));
    const poleHigh = Math.max(...poleSlice.map((b) => b.high));
    const poleMove = bars[consStart].close - bars[poleStart].open;
    const poleAmp = poleHigh - poleLow;
    const poleAtr = atr[consStart] || curAtr;
    if (Math.abs(poleMove) < poleAtr * 2.4 && poleAmp < poleAtr * 3.0) continue;

    const consBars = bars.slice(consStart);
    const half = Math.max(2, Math.floor(consBars.length / 2));
    const h1 = Math.max(...consBars.slice(0, half).map((b) => b.high));
    const h2 = Math.max(...consBars.slice(half).map((b) => b.high));
    const l1 = Math.min(...consBars.slice(0, half).map((b) => b.low));
    const l2 = Math.min(...consBars.slice(half).map((b) => b.low));
    const consRange = Math.max(...consBars.map((b) => b.high)) - Math.min(...consBars.map((b) => b.low));
    const effectiveMove = Math.max(Math.abs(poleMove), poleAmp * 0.85);
    const retraceRatio = consRange / Math.max(1e-9, effectiveMove);
    if (retraceRatio > 0.65) continue;

    const upRange1 = h1 - l1;
    const upRange2 = h2 - l2;
    const converging = upRange2 < upRange1 * 0.78 && h2 <= h1 && l2 >= l1;
    const qualityScore = (effectiveMove / Math.max(1e-9, poleAtr)) * (1.2 - retraceRatio);

    if (poleMove > 0 && h2 <= h1 * 1.008) {
      const isPennant = converging;
      const cand: AIChartPattern = {
        id: `pat-${isPennant ? "bpen" : "bflag"}-${consStart}`,
        name: isPennant ? "Bullish Pennant" : "Bull Flag",
        nameAr: isPennant ? "راية صاعدة" : "علم صاعد",
        bias: "bullish",
        confidence: retraceRatio <= 0.42 ? 82 : 74,
        necklinePrice: h2,
        targetPrice: h2 + effectiveMove,
        targetTime,
        status: lastBar.close >= h2 ? "completed" : "forming",
        points: [
          toPt("Pole", poleStart, bars[poleStart].timestamp, poleLow),
          toPt("Peak", consStart, bars[consStart].timestamp, Math.max(bars[consStart].high, h1)),
          toPt("Flag", n - 1, lastBar.timestamp, lastBar.close),
        ],
        upperTrendline: [
          toPt(undefined, consStart, consBars[0].timestamp, h1),
          toPt(undefined, n - 1, lastBar.timestamp, h2),
        ],
        lowerTrendline: [
          toPt(undefined, consStart, consBars[0].timestamp, l1),
          toPt(undefined, n - 1, lastBar.timestamp, l2),
        ],
      };
      if (!bestFlagCandidate || qualityScore > bestFlagCandidate.score) {
        bestFlagCandidate = { score: qualityScore, pattern: cand };
      }
    } else if (poleMove < 0 && l2 >= l1 * 0.992) {
      const isPennant = converging;
      const cand: AIChartPattern = {
        id: `pat-${isPennant ? "spen" : "sflag"}-${consStart}`,
        name: isPennant ? "Bearish Pennant" : "Bear Flag",
        nameAr: isPennant ? "راية هابطة" : "علم هابط",
        bias: "bearish",
        confidence: retraceRatio <= 0.42 ? 82 : 74,
        necklinePrice: l2,
        targetPrice: Math.max(1e-6, l2 - effectiveMove),
        targetTime,
        status: lastBar.close <= l2 ? "completed" : "forming",
        points: [
          toPt("Pole", poleStart, bars[poleStart].timestamp, poleHigh),
          toPt("Base", consStart, bars[consStart].timestamp, Math.min(bars[consStart].low, l1)),
          toPt("Flag", n - 1, lastBar.timestamp, lastBar.close),
        ],
        upperTrendline: [
          toPt(undefined, consStart, consBars[0].timestamp, h1),
          toPt(undefined, n - 1, lastBar.timestamp, h2),
        ],
        lowerTrendline: [
          toPt(undefined, consStart, consBars[0].timestamp, l1),
          toPt(undefined, n - 1, lastBar.timestamp, l2),
        ],
      };
      if (!bestFlagCandidate || qualityScore > bestFlagCandidate.score) {
        bestFlagCandidate = { score: qualityScore, pattern: cand };
      }
    }
  }
  if (bestFlagCandidate) {
    patterns.push(bestFlagCandidate.pattern);
  }

  // 6. Cup & Handle (Bullish U-shape + shallow handle)
  if (n >= 32) {
    const cupLen = Math.min(72, n - 6);
    const cupSlice = bars.slice(n - cupLen - 6, n - 5);
    const handleSlice = bars.slice(n - 6);
    if (cupSlice.length >= 20) {
      const leftLen = Math.max(4, Math.floor(cupSlice.length * 0.2));
      const midStart = Math.floor(cupSlice.length * 0.3);
      const midEnd = Math.floor(cupSlice.length * 0.7);
      const rightStart = Math.floor(cupSlice.length * 0.8);
      const leftRim = Math.max(...cupSlice.slice(0, leftLen).map((b) => b.high));
      const rightRim = Math.max(...cupSlice.slice(rightStart).map((b) => b.high));
      const cupBottom = Math.min(...cupSlice.slice(midStart, midEnd).map((b) => b.low));
      const cupDepth = Math.min(leftRim, rightRim) - cupBottom;
      const handleLow = Math.min(...handleSlice.map((b) => b.low));
      const rimDiffPct = Math.abs(leftRim - rightRim) / Math.max(1e-9, leftRim);
      const handleRetrace = (rightRim - handleLow) / Math.max(1e-9, cupDepth);

      if (
        cupDepth > curAtr * 2.2 &&
        rimDiffPct <= 0.035 &&
        handleRetrace >= 0.05 &&
        handleRetrace <= 0.45 &&
        handleLow > cupBottom
      ) {
        const rimLevel = (leftRim + rightRim) / 2;
        const bottomIdx = cupSlice.findIndex((b) => b.low === cupBottom);
        const absStart = n - cupLen - 6;
        patterns.push({
          id: `pat-cup-${absStart}`,
          name: "Cup & Handle",
          nameAr: "الكوب والعروة",
          bias: "bullish",
          confidence: rimDiffPct <= 0.015 ? 81 : 73,
          necklinePrice: rimLevel,
          targetPrice: rimLevel + cupDepth,
          targetTime,
          status: lastBar.close >= rimLevel ? "completed" : "forming",
          points: [
            toPt("LeftRim", absStart, cupSlice[0].timestamp, leftRim),
            toPt("CupLow", absStart + Math.max(0, bottomIdx), cupSlice[Math.max(0, bottomIdx)].timestamp, cupBottom),
            toPt("RightRim", n - 6, cupSlice[cupSlice.length - 1].timestamp, rightRim),
            toPt("Handle", n - 1, lastBar.timestamp, handleLow),
          ],
          necklineLine: [
            toPt(undefined, absStart, cupSlice[0].timestamp, rimLevel),
            toPt(undefined, n - 1, lastBar.timestamp, rimLevel),
          ],
        });
      }
    }
  }

  // 7. Rounding Top / Rounding Bottom (Quadratic curvature across recent 30..70 bars)
  if (n >= 28) {
    const rLen = Math.min(64, n);
    const rStart = n - rLen;
    const seg = bars.slice(rStart);
    const ys = seg.map((b) => b.close);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const spanY = Math.max(1e-9, maxY - minY);
    // Fit quadratic on normalized x in [-1, 1], y in [0, 1]
    const norm = ys.map((y, i) => ({
      x: (2 * i) / (rLen - 1) - 1,
      y: (y - minY) / spanY,
    }));
    let sx2 = 0;
    let sx4 = 0;
    let sy = 0;
    let sxy = 0;
    let sx2y = 0;
    for (const p of norm) {
      const x2 = p.x * p.x;
      sx2 += x2;
      sx4 += x2 * x2;
      sy += p.y;
      sxy += p.x * p.y;
      sx2y += x2 * p.y;
    }
    const denom = rLen * sx4 - sx2 * sx2;
    if (Math.abs(denom) > 1e-6 && spanY > curAtr * 2.0) {
      const a = (rLen * sx2y - sx2 * sy) / denom;
      const b = sxy / Math.max(1e-6, sx2);
      const c = (sy - a * sx2) / rLen;
      const meanY = sy / rLen;
      let ssRes = 0;
      let ssTot = 0;
      for (const p of norm) {
        const pred = a * p.x * p.x + b * p.x + c;
        ssRes += (p.y - pred) ** 2;
        ssTot += (p.y - meanY) ** 2;
      }
      const r2 = ssTot > 1e-6 ? 1 - ssRes / ssTot : 0;
      const hasCupAndHandle = patterns.some((p) => p.name === "Cup & Handle");
      if (r2 >= 0.52 && Math.abs(a) >= 0.45 && Math.abs(b) <= 0.38 && !hasCupAndHandle) {
        const isRoundingBottom = a > 0;
        const midBar = seg[Math.floor(rLen / 2)];
        const rim = isRoundingBottom ? maxY : minY;
        patterns.push({
          id: `pat-${isRoundingBottom ? "rbot" : "rtop"}-${rStart}`,
          name: isRoundingBottom ? "Rounding Bottom" : "Rounding Top",
          nameAr: isRoundingBottom ? "قاع مستدير" : "قمة مستديرة",
          bias: isRoundingBottom ? "bullish" : "bearish",
          confidence: Math.min(86, Math.round(64 + r2 * 24)),
          necklinePrice: rim,
          targetPrice: isRoundingBottom ? rim + spanY : Math.max(1e-6, rim - spanY),
          targetTime,
          status: "forming",
          points: [
            toPt("Start", rStart, seg[0].timestamp, seg[0].close),
            toPt("Arc", rStart + Math.floor(rLen / 2), midBar.timestamp, midBar.close),
            toPt("Rim", n - 1, lastBar.timestamp, lastBar.close),
          ],
          necklineLine: [
            toPt(undefined, rStart, seg[0].timestamp, rim),
            toPt(undefined, n - 1, lastBar.timestamp, rim),
          ],
        });
      }
    }
  }

  // 8. Wedges (Rising, Falling, Broadening) & Triangles (Ascending, Descending, Symmetrical)
  if (highs.length >= 2 && lows.length >= 2) {
    const hA = highs[highs.length - 2];
    const hB = highs[highs.length - 1];
    const lA = lows[lows.length - 2];
    const lB = lows[lows.length - 1];
    const hSpanBars = Math.max(1, hB.barIndex - hA.barIndex);
    const lSpanBars = Math.max(1, lB.barIndex - lA.barIndex);
    const sH = (hB.price - hA.price) / Math.max(1e-9, hA.price) / hSpanBars;
    const sL = (lB.price - lA.price) / Math.max(1e-9, lA.price) / lSpanBars;
    const flatEps = 0.00045;
    const heightSpan = Math.max(curAtr, Math.max(hA.price, hB.price) - Math.min(lA.price, lB.price));
    const upperLine: [AIChartPatternPoint, AIChartPatternPoint] = [
      toPt(undefined, hA.barIndex, hA.timestamp, hA.price),
      toPt(undefined, hB.barIndex, hB.timestamp, hB.price),
    ];
    const lowerLine: [AIChartPatternPoint, AIChartPatternPoint] = [
      toPt(undefined, lA.barIndex, lA.timestamp, lA.price),
      toPt(undefined, lB.barIndex, lB.timestamp, lB.price),
    ];

    if (sH > flatEps && sL < -flatEps) {
      patterns.push({
        id: `pat-bw-${lastBar.timestamp}`,
        name: "Broadening Wedge",
        nameAr: "وتد متسع",
        bias: lastBar.close >= (hB.price + lB.price) / 2 ? "bullish" : "bearish",
        confidence: 70,
        necklinePrice: (hB.price + lB.price) / 2,
        targetPrice:
          lastBar.close >= (hB.price + lB.price) / 2
            ? hB.price + heightSpan * 0.65
            : Math.max(1e-6, lB.price - heightSpan * 0.65),
        targetTime,
        upperTrendline: upperLine,
        lowerTrendline: lowerLine,
      });
    } else if (sH > flatEps && sL > flatEps && sH < sL * 0.85) {
      patterns.push({
        id: `pat-rw-${lastBar.timestamp}`,
        name: "Rising Wedge",
        nameAr: "وتد صاعد",
        bias: "bearish",
        confidence: 72,
        necklinePrice: lB.price,
        targetPrice: Math.max(1e-6, lB.price - heightSpan * 0.75),
        targetTime,
        upperTrendline: upperLine,
        lowerTrendline: lowerLine,
      });
    } else if (sH < -flatEps && sL < -flatEps && sL > sH * 0.85) {
      patterns.push({
        id: `pat-fw-${lastBar.timestamp}`,
        name: "Falling Wedge",
        nameAr: "وتد هابط",
        bias: "bullish",
        confidence: 72,
        necklinePrice: hB.price,
        targetPrice: hB.price + heightSpan * 0.75,
        targetTime,
        upperTrendline: upperLine,
        lowerTrendline: lowerLine,
      });
    } else if (Math.abs(sH) <= flatEps && sL > flatEps) {
      patterns.push({
        id: `pat-at-${lastBar.timestamp}`,
        name: "Ascending Triangle",
        nameAr: "مثلث صاعد",
        bias: "bullish",
        confidence: 71,
        necklinePrice: hB.price,
        targetPrice: hB.price + heightSpan * 0.8,
        targetTime,
        upperTrendline: upperLine,
        lowerTrendline: lowerLine,
      });
    } else if (Math.abs(sL) <= flatEps && sH < -flatEps) {
      patterns.push({
        id: `pat-dtri-${lastBar.timestamp}`,
        name: "Descending Triangle",
        nameAr: "مثلث هابط",
        bias: "bearish",
        confidence: 71,
        necklinePrice: lB.price,
        targetPrice: Math.max(1e-6, lB.price - heightSpan * 0.8),
        targetTime,
        upperTrendline: upperLine,
        lowerTrendline: lowerLine,
      });
    } else if (sH < -flatEps && sL > flatEps) {
      patterns.push({
        id: `pat-st-${lastBar.timestamp}`,
        name: "Symmetrical Triangle",
        nameAr: "مثلث متماثل",
        bias: "neutral",
        confidence: 65,
        necklinePrice: (hB.price + lB.price) / 2,
        targetPrice: null,
        targetTime,
        upperTrendline: upperLine,
        lowerTrendline: lowerLine,
      });
    }
  }

  patterns.sort((a, b) => b.confidence - a.confidence);
  return patterns.slice(0, 4);
}
