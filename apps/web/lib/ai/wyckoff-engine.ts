import {
  computeATRSeries,
  extractZigZagPivots,
  type SimpleBar,
} from "./elliott-engine";
import { formatAIPricePlain } from "./format";
import type { AIWyckoffAnalysis, AIWyckoffEvent } from "./types";

/**
 * Local $0 Wyckoff Method analyzer:
 * Detects Accumulation / Distribution trading range boxes, Phases A–E,
 * key structural events (SC/BC, AR, ST, Spring/UTAD, SOS/SOW, LPS/LPSY),
 * and Effort-vs-Result volume/spread absorption score.
 */
export function detectWyckoffStructure(
  bars: SimpleBar[],
  symbol?: string
): AIWyckoffAnalysis | null {
  const n = bars.length;
  if (n < 24) return null;

  const windowStart = Math.max(0, n - 120);
  const slice = bars.slice(windowStart);
  const m = slice.length;
  const atr = computeATRSeries(slice, 14);
  const avgVol =
    slice.reduce((acc, b) => acc + (b.volume ?? 0), 0) / Math.max(1, m);
  const avgSpread =
    slice.reduce((acc, b) => acc + Math.max(1e-9, b.high - b.low), 0) /
    Math.max(1, m);

  // Determine prior trend entering the trading range
  const leadEnd = Math.max(6, Math.floor(m * 0.25));
  const leadStartPrice = slice[0].close;
  const leadEndPrice = slice[leadEnd - 1].close;
  const overallDelta = slice[m - 1].close - slice[0].close;
  const priorDown = leadEndPrice <= leadStartPrice;

  // Find climax bar in first 55% of the window
  const climaxSearchEnd = Math.max(leadEnd + 2, Math.floor(m * 0.58));
  let scIdx = 0;
  let scScore = -1;
  let bcIdx = 0;
  let bcScore = -1;

  for (let i = 1; i < climaxSearchEnd; i++) {
    const b = slice[i];
    const spread = Math.max(1e-9, b.high - b.low);
    const volFactor = avgVol > 0 ? (b.volume ?? avgVol) / avgVol : 1;
    const spreadFactor = spread / Math.max(1e-9, avgSpread);
    const intensity = spreadFactor * (0.55 + 0.45 * volFactor);

    if (b.close <= b.open || b.low <= slice[scIdx].low) {
      const lowBonus =
        b.low <= Math.min(...slice.slice(0, i + 1).map((x) => x.low)) * 1.005
          ? 1.4
          : 1.0;
      if (intensity * lowBonus > scScore) {
        scScore = intensity * lowBonus;
        scIdx = i;
      }
    }
    if (b.close >= b.open || b.high >= slice[bcIdx].high) {
      const highBonus =
        b.high >= Math.max(...slice.slice(0, i + 1).map((x) => x.high)) * 0.995
          ? 1.4
          : 1.0;
      if (intensity * highBonus > bcScore) {
        bcScore = intensity * highBonus;
        bcIdx = i;
      }
    }
  }

  // Evaluate late range positioning + effort vs result to classify Accumulation vs Distribution
  const tailSlice = slice.slice(Math.floor(m * 0.45));
  let upEffortResult = 0;
  let downEffortResult = 0;
  for (const b of tailSlice) {
    const body = b.close - b.open;
    const spread = Math.max(1e-9, b.high - b.low);
    const volW = avgVol > 0 ? (b.volume ?? avgVol) / avgVol : 1;
    const closePos = (b.close - b.low) / spread;
    if (body >= 0) {
      upEffortResult += closePos * volW;
    } else {
      downEffortResult += (1 - closePos) * volW;
    }
  }

  const pivots = extractZigZagPivots(slice, 1.25);
  const lastClose = slice[m - 1].close;
  const midPrice =
    (Math.max(...slice.map((b) => b.high)) +
      Math.min(...slice.map((b) => b.low))) /
    2;

  const bullishTilt =
    // Prior markdown alone is not accumulation: require effort/result confirmation AND price recovery
    (priorDown && lastClose >= slice[scIdx].low && upEffortResult >= downEffortResult && lastClose >= midPrice) ||
    upEffortResult > downEffortResult * 1.06 ||
    (overallDelta >= 0 && lastClose >= midPrice);

  const isAccumulation = bullishTilt;
  const schematic: AIWyckoffAnalysis["schematic"] = isAccumulation
    ? priorDown
      ? "accumulation"
      : "reaccumulation"
    : !priorDown
      ? "distribution"
      : "redistribution";
  const direction: "bullish" | "bearish" = isAccumulation
    ? "bullish"
    : "bearish";

  const events: AIWyckoffEvent[] = [];
  const climaxIdx = isAccumulation ? scIdx : bcIdx;
  const climaxBar = slice[climaxIdx];
  const curAtr = atr[Math.min(atr.length - 1, climaxIdx)] || climaxBar.close * 0.01;

  if (isAccumulation) {
    events.push({
      id: `wy-sc-${climaxBar.timestamp}`,
      code: "SC",
      labelEn: "Selling Climax",
      labelAr: "ذروة البيع SC",
      price: climaxBar.low,
      timestamp: climaxBar.timestamp,
      barIndex: windowStart + climaxIdx,
      kind: "bullish",
    });

    // AR: highest high within 3..25 bars after SC
    const arEnd = Math.min(m - 1, climaxIdx + 24);
    let arIdx = Math.min(m - 1, climaxIdx + 1);
    for (let i = climaxIdx + 1; i <= arEnd; i++) {
      if (slice[i].high >= slice[arIdx].high) arIdx = i;
    }
    const arBar = slice[arIdx];
    events.push({
      id: `wy-ar-${arBar.timestamp}`,
      code: "AR",
      labelEn: "Automatic Rally",
      labelAr: "الارتداد التلقائي AR",
      price: arBar.high,
      timestamp: arBar.timestamp,
      barIndex: windowStart + arIdx,
      kind: "neutral",
    });

    const rangeLow = Math.min(climaxBar.low, ...slice.slice(climaxIdx, arIdx + 1).map((b) => b.low));
    const rangeHigh = Math.max(arBar.high, climaxBar.high);

    // ST: revisit near SC low after AR
    let stIdx = -1;
    for (let i = arIdx + 2; i < m - 2; i++) {
      if (
        slice[i].low <= rangeLow + curAtr * 0.9 &&
        slice[i].low >= rangeLow - curAtr * 0.25 &&
        slice[i].close >= rangeLow
      ) {
        stIdx = i;
        break;
      }
    }
    if (stIdx !== -1) {
      events.push({
        id: `wy-st-${slice[stIdx].timestamp}`,
        code: "ST",
        labelEn: "Secondary Test",
        labelAr: "الاختبار الثانوي ST",
        price: slice[stIdx].low,
        timestamp: slice[stIdx].timestamp,
        barIndex: windowStart + stIdx,
        kind: "bullish",
      });
    }

    // Spring: shakeout wick below rangeLow then close back inside range
    const springStart = stIdx !== -1 ? stIdx + 1 : arIdx + 2;
    let springIdx = -1;
    for (let i = springStart; i < m; i++) {
      if (slice[i].low < rangeLow && slice[i].close >= rangeLow - curAtr * 0.1) {
        springIdx = i;
      }
    }
    if (springIdx !== -1) {
      events.push({
        id: `wy-spring-${slice[springIdx].timestamp}`,
        code: "Spring",
        labelEn: "Spring Shakeout",
        labelAr: "كسر كاذب Spring",
        price: slice[springIdx].low,
        timestamp: slice[springIdx].timestamp,
        barIndex: windowStart + springIdx,
        kind: "bullish",
      });
    }

    // SOS: decisive breakout above rangeHigh (Creek)
    const sosStart = springIdx !== -1 ? springIdx + 1 : arIdx + 2;
    let sosIdx = -1;
    for (let i = sosStart; i < m; i++) {
      if (slice[i].close > rangeHigh) {
        sosIdx = i;
        break;
      }
    }
    if (sosIdx !== -1) {
      events.push({
        id: `wy-sos-${slice[sosIdx].timestamp}`,
        code: "SOS",
        labelEn: "Sign of Strength",
        labelAr: "إشارة القوة SOS",
        price: slice[sosIdx].high,
        timestamp: slice[sosIdx].timestamp,
        barIndex: windowStart + sosIdx,
        kind: "bullish",
      });
    }

    // LPS: pullback holding above rangeLow / near rangeHigh after Spring or SOS
    const lpsStart = sosIdx !== -1 ? sosIdx + 1 : springIdx !== -1 ? springIdx + 1 : -1;
    let lpsIdx = -1;
    if (lpsStart !== -1 && lpsStart < m) {
      const refSupport = sosIdx !== -1 ? rangeHigh * 0.992 : (rangeLow + rangeHigh) / 2;
      for (let i = lpsStart; i < m; i++) {
        if (slice[i].low >= refSupport * 0.985 && slice[i].close > slice[i].open) {
          lpsIdx = i;
        }
      }
      if (lpsIdx !== -1) {
        events.push({
          id: `wy-lps-${slice[lpsIdx].timestamp}`,
          code: "LPS",
          labelEn: "Last Point of Support",
          labelAr: "آخر نقطة دعم LPS",
          price: slice[lpsIdx].low,
          timestamp: slice[lpsIdx].timestamp,
          barIndex: windowStart + lpsIdx,
          kind: "bullish",
        });
      }
    }

    const phase: AIWyckoffAnalysis["phase"] =
      sosIdx !== -1 && lpsIdx !== -1 && lastClose > rangeHigh
        ? "E"
        : sosIdx !== -1
          ? "D"
          : springIdx !== -1
            ? "C"
            : stIdx !== -1
              ? "B"
              : "A";

    const effortRatio = upEffortResult / Math.max(0.01, upEffortResult + downEffortResult);
    const effortVsResultScore = Math.max(25, Math.min(96, Math.round(45 + effortRatio * 48 + (springIdx !== -1 ? 8 : 0))));
    const effortVsResultLabelEn =
      effortVsResultScore >= 72
        ? "Strong demand absorption on low-spread pullbacks"
        : effortVsResultScore >= 55
          ? "Balanced effort vs result inside range"
          : "Supply pressure still competing near resistance";
    const effortVsResultLabelAr =
      effortVsResultScore >= 72
        ? "امتصاص طلب قوي مع تراجع ضغط العرض عند القيعان"
        : effortVsResultScore >= 55
          ? "توازن نسبي بين الجهد (الحجم) والنتيجة (السعر)"
          : "لا يزال هناك ضغط عرض قرب مقاومة النطاق";

    const confidence = Math.min(92, 56 + events.length * 6 + (springIdx !== -1 ? 6 : 0));
    return {
      schematic,
      phase,
      direction,
      rangeLow,
      rangeHigh,
      creekOrIce: rangeHigh,
      timeStart: climaxBar.timestamp,
      timeEnd: slice[m - 1].timestamp,
      effortVsResultScore,
      effortVsResultLabelEn,
      effortVsResultLabelAr,
      events,
      confidence,
      summaryEn: `Wyckoff ${schematic} Phase ${phase} (${formatAIPricePlain(rangeLow, symbol)}–${formatAIPricePlain(rangeHigh, symbol)}) with ${events.map((e) => e.code).join(" → ")}. Effort/Result ${effortVsResultScore}/100.`,
      summaryAr: `تجميع وايكوف (المرحلة ${phase}) بين ${formatAIPricePlain(rangeLow, symbol)} و${formatAIPricePlain(rangeHigh, symbol)} عبر أحداث ${events.map((e) => e.code).join(" ← ")}. درجة الجهد/النتيجة ${effortVsResultScore}/100.`,
    };
  }

  // Distribution / Redistribution branch
  events.push({
    id: `wy-bc-${climaxBar.timestamp}`,
    code: "BC",
    labelEn: "Buying Climax",
    labelAr: "ذروة الشراء BC",
    price: climaxBar.high,
    timestamp: climaxBar.timestamp,
    barIndex: windowStart + climaxIdx,
    kind: "bearish",
  });

  const arEnd = Math.min(m - 1, climaxIdx + 24);
  let arIdx = Math.min(m - 1, climaxIdx + 1);
  for (let i = climaxIdx + 1; i <= arEnd; i++) {
    if (slice[i].low <= slice[arIdx].low) arIdx = i;
  }
  const arBar = slice[arIdx];
  events.push({
    id: `wy-ar-${arBar.timestamp}`,
    code: "AR",
    labelEn: "Automatic Reaction",
    labelAr: "الهبوط التلقائي AR",
    price: arBar.low,
    timestamp: arBar.timestamp,
    barIndex: windowStart + arIdx,
    kind: "neutral",
  });

  const rangeHigh = Math.max(climaxBar.high, ...slice.slice(climaxIdx, arIdx + 1).map((b) => b.high));
  const rangeLow = Math.min(arBar.low, climaxBar.low);

  let stIdx = -1;
  for (let i = arIdx + 2; i < m - 2; i++) {
    if (
      slice[i].high >= rangeHigh - curAtr * 0.9 &&
      slice[i].high <= rangeHigh + curAtr * 0.25 &&
      slice[i].close <= rangeHigh
    ) {
      stIdx = i;
      break;
    }
  }
  if (stIdx !== -1) {
    events.push({
      id: `wy-st-${slice[stIdx].timestamp}`,
      code: "ST",
      labelEn: "Secondary Test",
      labelAr: "الاختبار الثانوي ST",
      price: slice[stIdx].high,
      timestamp: slice[stIdx].timestamp,
      barIndex: windowStart + stIdx,
      kind: "bearish",
    });
  }

  const utadStart = stIdx !== -1 ? stIdx + 1 : arIdx + 2;
  let utadIdx = -1;
  for (let i = utadStart; i < m; i++) {
    if (slice[i].high > rangeHigh && slice[i].close <= rangeHigh + curAtr * 0.1) {
      utadIdx = i;
    }
  }
  if (utadIdx !== -1) {
    events.push({
      id: `wy-utad-${slice[utadIdx].timestamp}`,
      code: "UTAD",
      labelEn: "Upthrust After Distribution",
      labelAr: "اختراق كاذب علوي UTAD",
      price: slice[utadIdx].high,
      timestamp: slice[utadIdx].timestamp,
      barIndex: windowStart + utadIdx,
      kind: "bearish",
    });
  }

  const sowStart = utadIdx !== -1 ? utadIdx + 1 : arIdx + 2;
  let sowIdx = -1;
  for (let i = sowStart; i < m; i++) {
    if (slice[i].close < rangeLow) {
      sowIdx = i;
      break;
    }
  }
  if (sowIdx !== -1) {
    events.push({
      id: `wy-sow-${slice[sowIdx].timestamp}`,
      code: "SOW",
      labelEn: "Sign of Weakness",
      labelAr: "إشارة الضعف SOW",
      price: slice[sowIdx].low,
      timestamp: slice[sowIdx].timestamp,
      barIndex: windowStart + sowIdx,
      kind: "bearish",
    });
  }

  const lpsyStart = sowIdx !== -1 ? sowIdx + 1 : utadIdx !== -1 ? utadIdx + 1 : -1;
  let lpsyIdx = -1;
  if (lpsyStart !== -1 && lpsyStart < m) {
    const refRes = sowIdx !== -1 ? rangeLow * 1.008 : (rangeLow + rangeHigh) / 2;
    for (let i = lpsyStart; i < m; i++) {
      if (slice[i].high <= refRes * 1.015 && slice[i].close < slice[i].open) {
        lpsyIdx = i;
      }
    }
    if (lpsyIdx !== -1) {
      events.push({
        id: `wy-lpsy-${slice[lpsyIdx].timestamp}`,
        code: "LPSY",
        labelEn: "Last Point of Supply",
        labelAr: "آخر نقطة عرض LPSY",
        price: slice[lpsyIdx].high,
        timestamp: slice[lpsyIdx].timestamp,
        barIndex: windowStart + lpsyIdx,
        kind: "bearish",
      });
    }
  }

  // Silence unused pivot warning while benefiting from pivot context if needed
  void pivots;

  const phase: AIWyckoffAnalysis["phase"] =
    sowIdx !== -1 && lpsyIdx !== -1 && lastClose < rangeLow
      ? "E"
      : sowIdx !== -1
        ? "D"
        : utadIdx !== -1
          ? "C"
          : stIdx !== -1
            ? "B"
            : "A";

  const effortRatio = downEffortResult / Math.max(0.01, upEffortResult + downEffortResult);
  const effortVsResultScore = Math.max(25, Math.min(96, Math.round(45 + effortRatio * 48 + (utadIdx !== -1 ? 8 : 0))));
  const effortVsResultLabelEn =
    effortVsResultScore >= 72
      ? "Heavy supply distribution rejecting rallies near range high"
      : effortVsResultScore >= 55
        ? "Mixed distribution effort vs result inside range"
        : "Demand still attempting to hold Ice support";
  const effortVsResultLabelAr =
    effortVsResultScore >= 72
      ? "تصريف عرض قوي يرفض الصعود قرب قمة النطاق"
      : effortVsResultScore >= 55
        ? "تجاذب في الجهد والنتيجة داخل نطاق التصريف"
        : "لا تزال هناك محاولات دعم قرب قاع النطاق (Ice)";

  const confidence = Math.min(92, 56 + events.length * 6 + (utadIdx !== -1 ? 6 : 0));
  return {
    schematic,
    phase,
    direction,
    rangeLow,
    rangeHigh,
    creekOrIce: rangeLow,
    timeStart: climaxBar.timestamp,
    timeEnd: slice[m - 1].timestamp,
    effortVsResultScore,
    effortVsResultLabelEn,
    effortVsResultLabelAr,
    events,
    confidence,
    summaryEn: `Wyckoff ${schematic} Phase ${phase} (${formatAIPricePlain(rangeLow, symbol)}–${formatAIPricePlain(rangeHigh, symbol)}) with ${events.map((e) => e.code).join(" → ")}. Effort/Result ${effortVsResultScore}/100.`,
    summaryAr: `تصريف وايكوف (المرحلة ${phase}) بين ${formatAIPricePlain(rangeLow, symbol)} و${formatAIPricePlain(rangeHigh, symbol)} عبر أحداث ${events.map((e) => e.code).join(" ← ")}. درجة الجهد/النتيجة ${effortVsResultScore}/100.`,
  };
}
