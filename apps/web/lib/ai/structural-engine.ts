import {
  computeATRSeries,
  detectElliottWaves,
  extractZigZagPivots,
  medianBarStepMs,
  type SimpleBar,
} from "./elliott-engine";
export type { SimpleBar };
import type {
  AIAnalysisPayload,
  AIFibLevel,
  AISchool,
  AIStructureBreak,
  AITradeSetup,
  AIZone,
} from "./types";

function computeFibLadder(bars: SimpleBar[]): {
  levels: AIFibLevel[];
  oteZone: AIZone | null;
  trend: "bullish" | "bearish";
} {
  if (bars.length < 10) return { levels: [], oteZone: null, trend: "bullish" };
  let hiIdx = 0;
  let loIdx = 0;
  for (let i = 1; i < bars.length; i++) {
    if (bars[i].high >= bars[hiIdx].high) hiIdx = i;
    if (bars[i].low <= bars[loIdx].low) loIdx = i;
  }
  const hi = bars[hiIdx].high;
  const lo = bars[loIdx].low;
  const span = hi - lo;
  if (span <= 0) return { levels: [], oteZone: null, trend: "bullish" };

  const bullish = loIdx < hiIdx;
  const fromTime = bars[Math.min(hiIdx, loIdx)].timestamp;
  const toTime = bars[bars.length - 1].timestamp + medianBarStepMs(bars) * 4;
  const ratios = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0];

  const levels: AIFibLevel[] = ratios.map((r) => {
    const px = bullish ? hi - span * r : lo + span * r;
    return {
      ratio: r,
      label: `${(r * 100).toFixed(r === 0 || r === 0.5 || r === 1 ? 0 : 1)}%`,
      price: px,
      isGolden: r === 0.618 || r === 0.786,
      fromTime,
      toTime,
    };
  });

  const p618 = levels.find((l) => l.ratio === 0.618)!.price;
  const p786 = levels.find((l) => l.ratio === 0.786)!.price;
  const oteZone: AIZone = {
    id: `zone-ote-${fromTime}`,
    type: "OTE",
    label: bullish ? "Golden Pocket / OTE (61.8%–78.6%)" : "Bearish OTE Retrace (61.8%–78.6%)",
    price_high: Math.max(p618, p786),
    price_low: Math.min(p618, p786),
    time_start: fromTime,
    time_end: bars[bars.length - 1].timestamp,
    color: "#a855f7",
    status: "fresh",
    confidence: 78,
    rationale: "Optimal Trade Entry golden retracement pocket derived from full swing range.",
  };

  return { levels, oteZone, trend: bullish ? "bullish" : "bearish" };
}

function detectStructureAndZones(bars: SimpleBar[]): {
  zones: AIZone[];
  breaks: AIStructureBreak[];
  trend: "bullish" | "bearish" | "neutral";
} {
  const n = bars.length;
  if (n < 12) return { zones: [], breaks: [], trend: "neutral" };

  const lastBar = bars[n - 1];
  const atr = computeATRSeries(bars, 14);
  const pivots = extractZigZagPivots(bars, 1.6);
  const breaks: AIStructureBreak[] = [];
  let currentDir: "bullish" | "bearish" | null = null;
  let lastHighPivot: (typeof pivots)[number] | null = null;
  let lastLowPivot: (typeof pivots)[number] | null = null;

  for (const pv of pivots) {
    if (pv.kind === "high") {
      const tag = lastHighPivot ? (pv.price > lastHighPivot.price ? "HH" : "LH") : undefined;
      if (lastHighPivot && pv.price > lastHighPivot.price) {
        const breakBar = bars.find((b, idx) => idx > lastHighPivot!.barIndex && b.close > lastHighPivot!.price);
        if (breakBar) {
          const isChoch = currentDir === "bearish";
          breaks.push({
            id: `brk-${lastHighPivot.barIndex}-${pv.barIndex}`,
            kind: isChoch ? "CHoCH" : "BOS",
            direction: "bullish",
            price: lastHighPivot.price,
            fromTime: lastHighPivot.timestamp,
            toTime: breakBar.timestamp,
            swingTag: tag,
          });
          currentDir = "bullish";
        }
      }
      lastHighPivot = pv;
    } else {
      const tag = lastLowPivot ? (pv.price < lastLowPivot.price ? "LL" : "HL") : undefined;
      if (lastLowPivot && pv.price < lastLowPivot.price) {
        const breakBar = bars.find((b, idx) => idx > lastLowPivot!.barIndex && b.close < lastLowPivot!.price);
        if (breakBar) {
          const isChoch = currentDir === "bullish";
          breaks.push({
            id: `brk-${lastLowPivot.barIndex}-${pv.barIndex}`,
            kind: isChoch ? "CHoCH" : "BOS",
            direction: "bearish",
            price: lastLowPivot.price,
            fromTime: lastLowPivot.timestamp,
            toTime: breakBar.timestamp,
            swingTag: tag,
          });
          currentDir = "bearish";
        }
      }
      lastLowPivot = pv;
    }
  }

  const zones: AIZone[] = [];

  // 1. 3-bar Fair Value Gaps (FVG) + real mitigation tracking
  for (let i = Math.max(2, n - 90); i < n; i++) {
    const a = bars[i - 2];
    const c = bars[i];
    const curAtr = atr[i] || c.close * 0.004;
    if (c.low > a.high && c.low - a.high > curAtr * 0.18) {
      let mitigated = false;
      for (let j = i + 1; j < n; j++) {
        if (bars[j].close < a.high) {
          mitigated = true;
          break;
        }
      }
      zones.push({
        id: `fvg-bull-${c.timestamp}`,
        type: "FVG",
        label: `Bullish FVG${mitigated ? " (Mitigated)" : ""}`,
        price_high: c.low,
        price_low: a.high,
        time_start: a.timestamp,
        time_end: lastBar.timestamp,
        color: "#22c55e",
        status: mitigated ? "mitigated" : "fresh",
        confidence: mitigated ? 45 : 79,
        rationale: "3-candle bullish liquidity imbalance remaining unfilled at origin bar.",
      });
    } else if (a.low > c.high && a.low - c.high > curAtr * 0.18) {
      let mitigated = false;
      for (let j = i + 1; j < n; j++) {
        if (bars[j].close > a.low) {
          mitigated = true;
          break;
        }
      }
      zones.push({
        id: `fvg-bear-${c.timestamp}`,
        type: "FVG",
        label: `Bearish FVG${mitigated ? " (Mitigated)" : ""}`,
        price_high: a.low,
        price_low: c.high,
        time_start: a.timestamp,
        time_end: lastBar.timestamp,
        color: "#ef4444",
        status: mitigated ? "mitigated" : "fresh",
        confidence: mitigated ? 45 : 79,
        rationale: "3-candle bearish liquidity imbalance above price.",
      });
    }
  }

  // 2. Impulse Order Blocks (OB) / Supply & Demand zones
  for (let i = Math.max(3, n - 100); i < n - 2; i++) {
    const b0 = bars[i];
    const b1 = bars[i + 1];
    const b2 = bars[i + 2];
    const curAtr = atr[i] || b0.close * 0.005;
    if (b0.close < b0.open && b1.close > b1.open && b2.close - b0.low > curAtr * 1.65) {
      let mitigated = false;
      for (let j = i + 3; j < n; j++) {
        if (bars[j].close < b0.low) {
          mitigated = true;
          break;
        }
      }
      zones.push({
        id: `ob-bull-${b0.timestamp}`,
        type: "OB",
        label: `Bullish OB / Demand${mitigated ? " (Tested)" : ""}`,
        price_high: Math.max(b0.open, b0.close),
        price_low: b0.low,
        time_start: b0.timestamp,
        time_end: lastBar.timestamp,
        color: "#22c55e",
        status: mitigated ? "mitigated" : "fresh",
        confidence: mitigated ? 52 : 84,
        rationale: "Last bearish candle before strong impulsive displacement upward.",
      });
    } else if (b0.close > b0.open && b1.close < b1.open && b0.high - b2.close > curAtr * 1.65) {
      let mitigated = false;
      for (let j = i + 3; j < n; j++) {
        if (bars[j].close > b0.high) {
          mitigated = true;
          break;
        }
      }
      zones.push({
        id: `ob-bear-${b0.timestamp}`,
        type: "OB",
        label: `Bearish OB / Supply${mitigated ? " (Tested)" : ""}`,
        price_high: b0.high,
        price_low: Math.min(b0.open, b0.close),
        time_start: b0.timestamp,
        time_end: lastBar.timestamp,
        color: "#ef4444",
        status: mitigated ? "mitigated" : "fresh",
        confidence: mitigated ? 52 : 84,
        rationale: "Last bullish candle before strong impulsive displacement downward.",
      });
    }
  }

  // Keep highest-quality zones (prefer fresh, most recent)
  zones.sort((a, b) => {
    const freshScore = (b.status === "fresh" ? 1 : 0) - (a.status === "fresh" ? 1 : 0);
    if (freshScore !== 0) return freshScore;
    return b.time_start - a.time_start;
  });

  // 3. Always surface top Swing Resistance & Support SR zones
  if (lastHighPivot) {
    zones.push({
      id: `sr-res-${lastHighPivot.timestamp}`,
      type: "SR",
      label: "Swing Resistance",
      price_high: lastHighPivot.price * 1.002,
      price_low: lastHighPivot.price * 0.998,
      time_start: lastHighPivot.timestamp,
      time_end: lastBar.timestamp,
      color: "#f59e0b",
      status: "fresh",
      confidence: 74,
      rationale: "Recent verified structural swing high acting as liquidity resistance.",
    });
  }
  if (lastLowPivot) {
    zones.push({
      id: `sr-sup-${lastLowPivot.timestamp}`,
      type: "SR",
      label: "Swing Support",
      price_high: lastLowPivot.price * 1.002,
      price_low: lastLowPivot.price * 0.998,
      time_start: lastLowPivot.timestamp,
      time_end: lastBar.timestamp,
      color: "#38bdf8",
      status: "fresh",
      confidence: 74,
      rationale: "Recent verified structural swing low acting as demand support.",
    });
  }

  return {
    zones: zones.slice(0, 6),
    breaks: breaks.slice(-6),
    trend: currentDir ?? (lastBar.close >= bars[0].close ? "bullish" : "bearish"),
  };
}

function buildTradeSetup(
  bars: SimpleBar[],
  bias: "bullish" | "bearish" | "neutral",
  zones: AIZone[],
  invalidationPrice: number | null
): AITradeSetup | null {
  if (bars.length < 5) return null;
  const lastBar = bars[bars.length - 1];
  const atr = computeATRSeries(bars, 14);
  const curAtr = atr[bars.length - 1] || lastBar.close * 0.01;
  const direction: "long" | "short" = bias === "bearish" ? "short" : "long";
  const stepMs = medianBarStepMs(bars);

  const freshBull = zones.find((z) => z.status === "fresh" && (z.type === "OB" || z.type === "FVG" || z.type === "SR") && z.price_high <= lastBar.close * 1.01);
  const freshBear = zones.find((z) => z.status === "fresh" && (z.type === "OB" || z.type === "FVG" || z.type === "SR") && z.price_low >= lastBar.close * 0.99);

  if (direction === "long") {
    const entry = lastBar.close;
    const rawSl = invalidationPrice && invalidationPrice < entry
      ? invalidationPrice
      : freshBull
        ? freshBull.price_low - curAtr * 0.35
        : entry - curAtr * 1.8;
    const risk = Math.max(curAtr * 0.5, entry - rawSl);
    const stopLoss = entry - risk;
    const tp1 = entry + risk * 1.8;
    const tp2 = entry + risk * 3.0;
    return {
      id: `setup-long-${lastBar.timestamp}`,
      direction: "long",
      entry,
      stopLoss,
      tp1,
      tp2,
      riskReward: Number(((tp1 - entry) / risk).toFixed(2)),
      timeStart: lastBar.timestamp,
      timeEnd: lastBar.timestamp + stepMs * 16,
      rationaleEn: `Long bias targeting ${tp1.toFixed(2)} / ${tp2.toFixed(2)} with structural stop below ${stopLoss.toFixed(2)}.`,
      rationaleAr: `صفقة شراء مستهدفة ${tp1.toFixed(2)} ثم ${tp2.toFixed(2)} مع وقف خسارة هيكلي أسفل ${stopLoss.toFixed(2)}.`,
    };
  }

  const entry = lastBar.close;
  const rawSl = invalidationPrice && invalidationPrice > entry
    ? invalidationPrice
    : freshBear
      ? freshBear.price_high + curAtr * 0.35
      : entry + curAtr * 1.8;
  const risk = Math.max(curAtr * 0.5, rawSl - entry);
  const stopLoss = entry + risk;
  const tp1 = entry - risk * 1.8;
  const tp2 = entry - risk * 3.0;
  return {
    id: `setup-short-${lastBar.timestamp}`,
    direction: "short",
    entry,
    stopLoss,
    tp1,
    tp2,
    riskReward: Number(((entry - tp1) / risk).toFixed(2)),
    timeStart: lastBar.timestamp,
    timeEnd: lastBar.timestamp + stepMs * 16,
    rationaleEn: `Short bias targeting ${tp1.toFixed(2)} / ${tp2.toFixed(2)} with structural stop above ${stopLoss.toFixed(2)}.`,
    rationaleAr: `صفقة بيع مستهدفة ${tp1.toFixed(2)} ثم ${tp2.toFixed(2)} مع وقف خسارة هيكلي أعلى ${stopLoss.toFixed(2)}.`,
  };
}

/**
 * Full zero-cost client structural + Elliott Wave analyzer.
 * Runs synchronously in milliseconds for any symbol/timeframe/school.
 */
export function analyzeChartLocally(
  bars: SimpleBar[],
  school: AISchool,
  symbol: string,
  timeframe: string
): AIAnalysisPayload {
  const windowBars = bars.slice(-220);
  const { primary: primaryWave, alternate: alternateWave } = detectElliottWaves(windowBars);
  const { zones: baseZones, breaks, trend } = detectStructureAndZones(windowBars);
  const { levels: fibLevels, oteZone } = computeFibLadder(windowBars);

  const zones: AIZone[] = [...baseZones];
  if ((school === "fibonacci" || school === "ict" || school === "confluence" || school === "elliott") && oteZone) {
    zones.unshift(oteZone);
  }

  // Filter zones gently when user picked a specific sub-school while preserving Confluence full view
  const filteredZones =
    school === "sr"
      ? zones.filter((z) => z.type === "SR" || z.type === "OB")
      : school === "fibonacci"
        ? zones.filter((z) => z.type === "OTE" || z.type === "SR")
        : zones;

  const bias: "bullish" | "bearish" | "neutral" =
    school === "elliott" && primaryWave
      ? primaryWave.direction
      : primaryWave && primaryWave.confidence >= 74 && trend === primaryWave.direction
        ? primaryWave.direction
        : trend;

  const invalidationPrice =
    primaryWave?.invalidationPrice ??
    (bias === "bullish"
      ? windowBars[windowBars.length - 1]?.low * 0.985
      : windowBars[windowBars.length - 1]?.high * 1.015) ??
    null;

  const tradeSetup = buildTradeSetup(windowBars, bias, filteredZones, invalidationPrice);
  const confidence = Math.round(
    primaryWave
      ? primaryWave.confidence * 0.55 + (breaks.length > 0 ? 32 : 20)
      : breaks.length > 0
        ? 72
        : 60
  );

  const freshCount = filteredZones.filter((z) => z.status === "fresh").length;
  const bosCount = breaks.filter((b) => b.kind === "BOS").length;
  const chochCount = breaks.filter((b) => b.kind === "CHoCH").length;

  const summaryEn = primaryWave
    ? `${symbol} (${timeframe}) shows ${bias.toUpperCase()} structure (${confidence}% confidence). ${primaryWave.summaryEn} Detected ${freshCount} active supply/demand/FVG zones, ${bosCount} BOS and ${chochCount} CHoCH breaks.`
    : `${symbol} (${timeframe}) shows ${bias.toUpperCase()} structure with ${freshCount} active OB/FVG/SR zones, ${bosCount} BOS and ${chochCount} CHoCH structural shifts.`;

  const summaryAr = primaryWave
    ? `تحليل ${symbol} (${timeframe}): الاتجاه المرجّح ${bias === "bullish" ? "صاعد" : bias === "bearish" ? "هابط" : "محايد"} (ثقة ${confidence}%). ${primaryWave.summaryAr} تم رصد ${freshCount} مناطق سيولة/أوامر نشطة مع ${bosCount} كسر هيكل BOS و${chochCount} تغير اتجاه CHoCH.`
    : `تحليل ${symbol} (${timeframe}): اتجاه ${bias === "bullish" ? "صاعد" : bias === "bearish" ? "هابط" : "محايد"} مع ${freshCount} مناطق سيولة نشطة و${bosCount} BOS و${chochCount} CHoCH.`;

  return {
    id: `local-${Date.now()}`,
    symbol,
    timeframe,
    school,
    bias,
    confidence,
    summaryAr,
    summaryEn,
    zones: filteredZones,
    primaryWave,
    alternateWave,
    structureBreaks: breaks,
    fibLevels,
    tradeSetup,
    invalidationPrice,
    source: "local",
    createdAt: new Date().toISOString(),
  };
}

/** Answer contextual Q&A queries instantaneously at $0 from the computed analysis. */
export function answerLocalQuestion(
  query: string,
  analysis: AIAnalysisPayload | null,
  bars: SimpleBar[],
  locale: "ar" | "en"
): string {
  const tx = (ar: string, en: string) => (locale === "ar" ? ar : en);
  if (!analysis || bars.length === 0) {
    return tx("شغّل التحليل الذكي أولاً لقراءة الموجات والمناطق.", "Run the chart AI scan first to inspect live waves and zones.");
  }
  const q = query.toLowerCase();
  const lastClose = bars[bars.length - 1].close;

  if (q.includes("invalid") || q.includes("إلغاء") || q.includes("stop") || q.includes("وقف")) {
    const inv = analysis.invalidationPrice;
    if (!inv) return tx("لا يوجد مستوى إلغاء محدد حالياً.", "No structural invalidation level active.");
    const dist = (((inv - lastClose) / lastClose) * 100).toFixed(2);
    return tx(
      `مستوى الإلغاء الهيكلي عند ${inv.toFixed(2)} (${dist}% عن السعر الحالي ${lastClose.toFixed(2)}). كسر هذا السعر يُبطل العدّ الموجي الأساسي.`,
      `Structural invalidation sits at ${inv.toFixed(2)} (${dist}% from current price ${lastClose.toFixed(2)}). A breach invalidates the primary wave count.`
    );
  }

  if (q.includes("wave") || q.includes("target") || q.includes("موج") || q.includes("هدف")) {
    const w = analysis.primaryWave;
    if (!w) {
      const setup = analysis.tradeSetup;
      return setup
        ? tx(`الأهداف الهيكلية عند ${setup.tp1.toFixed(2)} و${setup.tp2.toFixed(2)}.`, `Structural targets sit at ${setup.tp1.toFixed(2)} and ${setup.tp2.toFixed(2)}.`)
        : tx("لم يكتمل عد موجي واضح على الإطار الحالي.", "No complete Elliott impulse confirmed on this window yet.");
    }
    return tx(
      `العد الأساسي (${w.degree} - ${w.activeWave}): ${w.summaryAr} (${w.cardinalRules.filter((r) => r.passed).length}/${w.cardinalRules.length} قواعد أساسية محققة).`,
      `Primary count (${w.degree} — ${w.activeWave}): ${w.summaryEn} (${w.cardinalRules.filter((r) => r.passed).length}/${w.cardinalRules.length} cardinal rules passed).`
    );
  }

  if (q.includes("alt") || q.includes("بديل") || q.includes("scenario")) {
    const alt = analysis.alternateWave;
    return alt
      ? tx(
          `السيناريو البديل (${alt.degree}, ثقة ${alt.confidence}%): ${alt.summaryAr}`,
          `Alternate count (${alt.degree}, ${alt.confidence}% confidence): ${alt.summaryEn}`
        )
      : tx("لا يوجد سيناريو بديل بارز خلاف العد الأساسي.", "No secondary wave count scored cleanly against the primary count.");
  }

  if (q.includes("entry") || q.includes("setup") || q.includes("r:r") || q.includes("دخول") || q.includes("صفقة")) {
    const s = analysis.tradeSetup;
    if (!s) return tx("لا توجد صفقة جاهزة حالياً.", "No active setup computed.");
    return tx(
      `${s.rationaleAr} (نسبة العائد للمخاطرة 1:${s.riskReward}).`,
      `${s.rationaleEn} (Risk/Reward 1:${s.riskReward}).`
    );
  }

  const freshZones = analysis.zones.filter((z) => z.status === "fresh").slice(0, 3);
  const zoneText = freshZones
    .map((z) => `${z.label} (${z.price_low.toFixed(2)}–${z.price_high.toFixed(2)})`)
    .join(" | ");
  return tx(
    `${analysis.summaryAr}${zoneText ? `\nأبرز المناطق النشطة: ${zoneText}` : ""}`,
    `${analysis.summaryEn}${zoneText ? `\nTop fresh zones: ${zoneText}` : ""}`
  );
}
