import { detectCandlePatterns } from "@/lib/candle-patterns";
import {
  computeATRSeries,
  extractZigZagPivots,
  type SimpleBar,
} from "./elliott-engine";
import { formatAIPricePlain } from "./format";
import type {
  AIPriceActionAnalysis,
  AIPriceActionBreakout,
  AIPriceActionCluster,
  AIPriceActionQuasimodo,
  AIZone,
} from "./types";

/**
 * Local $0 Price Action & Supply/Demand engine:
 * - Fresh vs Tested RBR / DBD / RBD / DBR zones
 * - Quasimodo (QML) Over-and-Under setups
 * - Support/Resistance Flip zones
 * - Inside Bar & Fakey breakouts
 * - Engulfing / Pin-Bar candle clusters
 */
export function detectPriceActionAndSD(
  bars: SimpleBar[],
  symbol?: string
): AIPriceActionAnalysis {
  const n = bars.length;
  const lastBar = bars[n - 1];
  if (n < 16 || !lastBar) {
    return {
      zones: [],
      quasimodo: null,
      breakouts: [],
      clusters: [],
      direction: "neutral",
      confidence: 50,
      summaryEn: "Insufficient bars for Price Action & Supply/Demand scan.",
      summaryAr: "الشموع غير كافية لتحليل البرايس أكشن والعرض والطلب.",
    };
  }

  const atr = computeATRSeries(bars, 14);
  const zones: AIZone[] = [];

  // 1. Supply & Demand Bases: RBR, DBD, RBD, DBR with Fresh vs Tested tracking
  for (let i = Math.max(2, n - 96); i < n - 3; i++) {
    const legIn = bars[i - 1];
    const base = bars[i];
    const legOut = bars[i + 1];
    const curAtr = atr[i] || base.close * 0.005;
    const baseRange = Math.max(1e-9, base.high - base.low);
    const baseBody = Math.abs(base.close - base.open);
    const isSmallBase = baseBody <= curAtr * 0.85 && baseRange <= curAtr * 1.45;
    if (!isSmallBase) continue;

    const legInMove = legIn.close - legIn.open;
    const legOutMove = legOut.close - legOut.open;
    const strongUpOut = legOutMove >= curAtr * 1.1 && legOut.close > base.high;
    const strongDownOut = -legOutMove >= curAtr * 1.1 && legOut.close < base.low;

    if (strongUpOut) {
      const patternTag = legInMove >= 0 ? "RBR" : "DBR";
      let tested = false;
      let broken = false;
      for (let j = i + 2; j < n; j++) {
        if (bars[j].close < base.low) {
          broken = true;
          break;
        }
        if (bars[j].low <= base.high) tested = true;
      }
      if (!broken) {
        zones.push({
          id: `pa-${patternTag.toLowerCase()}-${base.timestamp}`,
          type: "DEMAND",
          patternTag,
          label: `${patternTag} Demand (${tested ? "Tested" : "Fresh"})`,
          price_high: Math.max(base.open, base.close, base.high - baseRange * 0.2),
          price_low: base.low,
          time_start: base.timestamp,
          time_end: lastBar.timestamp,
          color: "#10b981",
          status: tested ? "mitigated" : "fresh",
          confidence: tested ? 64 : 84,
          rationale: `${patternTag} demand base before bullish impulse.`,
        });
      }
    } else if (strongDownOut) {
      const patternTag = legInMove <= 0 ? "DBD" : "RBD";
      let tested = false;
      let broken = false;
      for (let j = i + 2; j < n; j++) {
        if (bars[j].close > base.high) {
          broken = true;
          break;
        }
        if (bars[j].high >= base.low) tested = true;
      }
      if (!broken) {
        zones.push({
          id: `pa-${patternTag.toLowerCase()}-${base.timestamp}`,
          type: "SUPPLY",
          patternTag,
          label: `${patternTag} Supply (${tested ? "Tested" : "Fresh"})`,
          price_high: base.high,
          price_low: Math.min(base.open, base.close, base.low + baseRange * 0.2),
          time_start: base.timestamp,
          time_end: lastBar.timestamp,
          color: "#ef4444",
          status: tested ? "mitigated" : "fresh",
          confidence: tested ? 64 : 84,
          rationale: `${patternTag} supply base before bearish impulse.`,
        });
      }
    }
  }

  // 2. S/R Flip zones (former resistance broken and retested as support, or vice-versa)
  const pivots = extractZigZagPivots(bars, 1.35);
  for (let i = 0; i < pivots.length - 1; i++) {
    const pv = pivots[i];
    const curAtr = atr[Math.min(n - 1, pv.barIndex)] || pv.price * 0.005;
    if (pv.kind === "high") {
      const breakIdx = bars.findIndex((b, idx) => idx > pv.barIndex + 1 && b.close > pv.price + curAtr * 0.25);
      if (breakIdx !== -1 && breakIdx < n - 1) {
        const retest = bars.slice(breakIdx + 1).some((b) => b.low <= pv.price + curAtr * 0.35 && b.close >= pv.price - curAtr * 0.2);
        if (retest) {
          zones.push({
            id: `pa-srflip-bull-${pv.timestamp}`,
            type: "SR_FLIP",
            patternTag: "SR_FLIP",
            label: "R→S Flip Zone",
            price_high: pv.price + curAtr * 0.25,
            price_low: pv.price - curAtr * 0.25,
            time_start: pv.timestamp,
            time_end: lastBar.timestamp,
            color: "#06b6d4",
            status: "fresh",
            confidence: 78,
            rationale: "Prior swing resistance flipped into active support.",
          });
        }
      }
    } else {
      const breakIdx = bars.findIndex((b, idx) => idx > pv.barIndex + 1 && b.close < pv.price - curAtr * 0.25);
      if (breakIdx !== -1 && breakIdx < n - 1) {
        const retest = bars.slice(breakIdx + 1).some((b) => b.high >= pv.price - curAtr * 0.35 && b.close <= pv.price + curAtr * 0.2);
        if (retest) {
          zones.push({
            id: `pa-srflip-bear-${pv.timestamp}`,
            type: "SR_FLIP",
            patternTag: "SR_FLIP",
            label: "S→R Flip Zone",
            price_high: pv.price + curAtr * 0.25,
            price_low: pv.price - curAtr * 0.25,
            time_start: pv.timestamp,
            time_end: lastBar.timestamp,
            color: "#f97316",
            status: "fresh",
            confidence: 78,
            rationale: "Prior swing support flipped into active resistance.",
          });
        }
      }
    }
  }

  // 3. Quasimodo (QML) Over-and-Under pattern (supports both fresh break & retracement bounce):
  let quasimodo: AIPriceActionQuasimodo | null = null;
  for (let i = pivots.length - 4; i >= Math.max(0, pivots.length - 7); i--) {
    const p0 = pivots[i];
    const p1 = pivots[i + 1];
    const p2 = pivots[i + 2];
    const p3 = pivots[i + 3];
    if (p0.kind === "high" && p1.kind === "low" && p2.kind === "high" && p3.kind === "low") {
      if (p2.price > p0.price && p3.price < p1.price && lastBar.close <= p2.price) {
        const curAtr = atr[n - 1] || lastBar.close * 0.005;
        quasimodo = {
          direction: "bearish",
          qmlPrice: p0.price,
          qmlTime: p0.timestamp,
          mplPrice: (p0.price + p2.price) / 2,
          overUnderTime: p2.timestamp,
          confidence: 82,
          summaryEn: `Bearish Quasimodo (QML) at ${formatAIPricePlain(p0.price, symbol)} (HH followed by LL break).`,
          summaryAr: `نموذج كوازيمودو هابط (QML) عند ${formatAIPricePlain(p0.price, symbol)} (قمة أعلى تلاها كسر لقاع أدنى).`,
        };
        zones.push({
          id: `pa-qml-bear-${p0.timestamp}`,
          type: "QML",
          patternTag: "QML",
          label: "Bearish QML Level",
          price_high: p0.price + curAtr * 0.3,
          price_low: p0.price - curAtr * 0.2,
          time_start: p0.timestamp,
          time_end: lastBar.timestamp,
          color: "#ec4899",
          status: lastBar.high >= p0.price ? "mitigated" : "fresh",
          confidence: 82,
          rationale: "Quasimodo left-shoulder supply level after Higher High + Lower Low.",
        });
        break;
      }
    } else if (p0.kind === "low" && p1.kind === "high" && p2.kind === "low" && p3.kind === "high") {
      if (p2.price < p0.price && p3.price > p1.price && lastBar.close >= p2.price) {
        const curAtr = atr[n - 1] || lastBar.close * 0.005;
        quasimodo = {
          direction: "bullish",
          qmlPrice: p0.price,
          qmlTime: p0.timestamp,
          mplPrice: (p0.price + p2.price) / 2,
          overUnderTime: p2.timestamp,
          confidence: 82,
          summaryEn: `Bullish Quasimodo (QML) at ${formatAIPricePlain(p0.price, symbol)} (LL followed by HH break).`,
          summaryAr: `نموذج كوازيمودو صاعد (QML) عند ${formatAIPricePlain(p0.price, symbol)} (قاع أدنى تلاه كسر لقمة أعلى).`,
        };
        zones.push({
          id: `pa-qml-bull-${p0.timestamp}`,
          type: "QML",
          patternTag: "QML",
          label: "Bullish QML Level",
          price_high: p0.price + curAtr * 0.2,
          price_low: p0.price - curAtr * 0.3,
          time_start: p0.timestamp,
          time_end: lastBar.timestamp,
          color: "#14b8a6",
          status: lastBar.low <= p0.price ? "mitigated" : "fresh",
          confidence: 82,
          rationale: "Quasimodo left-shoulder demand level after Lower Low + Higher High.",
        });
        break;
      }
    }
  }

  // 4. Inside Bar & Fakey breakouts across recent 25 bars
  const breakouts: AIPriceActionBreakout[] = [];
  for (let i = Math.max(2, n - 25); i < n; i++) {
    const mother = bars[i - 2];
    const inside = bars[i - 1];
    const cur = bars[i];
    const isInside = inside.high <= mother.high && inside.low >= mother.low;
    if (!isInside) continue;

    if (cur.low < mother.low && cur.close > mother.low) {
      breakouts.push({
        id: `pa-fakey-bull-${cur.timestamp}`,
        kind: "Fakey Bullish",
        direction: "bullish",
        price: cur.close,
        motherHigh: mother.high,
        motherLow: mother.low,
        timestamp: cur.timestamp,
      });
    } else if (cur.high > mother.high && cur.close < mother.high) {
      breakouts.push({
        id: `pa-fakey-bear-${cur.timestamp}`,
        kind: "Fakey Bearish",
        direction: "bearish",
        price: cur.close,
        motherHigh: mother.high,
        motherLow: mother.low,
        timestamp: cur.timestamp,
      });
    } else if (i >= n - 3) {
      breakouts.push({
        id: `pa-ib-${inside.timestamp}`,
        kind: "Inside Bar",
        direction: cur.close >= mother.high ? "bullish" : cur.close <= mother.low ? "bearish" : "bullish",
        price: inside.close,
        motherHigh: mother.high,
        motherLow: mother.low,
        timestamp: inside.timestamp,
      });
    }
  }

  // 5. Engulfing & Pin Bar clusters via candle-patterns helper
  const candleHits = detectCandlePatterns(bars);
  const clusters: AIPriceActionCluster[] = [];
  const pinEngulfCodes = new Set(["ENG", "BENG", "SENG", "HAM", "IHAM", "SS", "HM", "PIN"]);
  let bullHits = 0;
  let bearHits = 0;
  for (let i = Math.max(0, n - 18); i < n; i++) {
    const hit = candleHits[i];
    if (!hit) continue;
    const isPinOrEngulf =
      pinEngulfCodes.has(hit.code) ||
      /engulf|hammer|shooting|pin|star/i.test(hit.nameEn);
    if (!isPinOrEngulf) continue;
    if (hit.bull === true) bullHits++;
    if (hit.bull === false) bearHits++;
  }
  if (bullHits >= 1) {
    clusters.push({
      id: `pa-cluster-bull-${lastBar.timestamp}`,
      labelEn: `Bullish Pin/Engulfing Cluster (${bullHits})`,
      labelAr: `تكتل شموع ابتلاع/بن بار صاعد (${bullHits})`,
      direction: "bullish",
      price: lastBar.close,
      timestamp: lastBar.timestamp,
      count: bullHits,
    });
  }
  if (bearHits >= 1) {
    clusters.push({
      id: `pa-cluster-bear-${lastBar.timestamp}`,
      labelEn: `Bearish Pin/Engulfing Cluster (${bearHits})`,
      labelAr: `تكتل شموع ابتلاع/بن بار هابط (${bearHits})`,
      direction: "bearish",
      price: lastBar.close,
      timestamp: lastBar.timestamp,
      count: bearHits,
    });
  }

  zones.sort((a, b) => {
    const freshScore = (b.status === "fresh" ? 1 : 0) - (a.status === "fresh" ? 1 : 0);
    if (freshScore !== 0) return freshScore;
    return (b.confidence ?? 0) - (a.confidence ?? 0);
  });
  const topZones = zones.slice(0, 6);

  const bullScore =
    topZones.filter((z) => z.type === "DEMAND" && z.status === "fresh").length * 2 +
    (quasimodo?.direction === "bullish" ? 2 : 0) +
    breakouts.filter((b) => b.direction === "bullish").length +
    bullHits;
  const bearScore =
    topZones.filter((z) => z.type === "SUPPLY" && z.status === "fresh").length * 2 +
    (quasimodo?.direction === "bearish" ? 2 : 0) +
    breakouts.filter((b) => b.direction === "bearish").length +
    bearHits;

  const direction: "bullish" | "bearish" | "neutral" =
    bullScore > bearScore ? "bullish" : bearScore > bullScore ? "bearish" : "neutral";
  const freshCount = topZones.filter((z) => z.status === "fresh").length;
  const confidence = Math.min(90, 56 + freshCount * 6 + (quasimodo ? 8 : 0) + (breakouts.length > 0 ? 5 : 0));

  return {
    zones: topZones,
    quasimodo,
    breakouts: breakouts.slice(-4),
    clusters,
    direction,
    confidence,
    summaryEn: `Price Action S&D: ${freshCount} fresh RBR/DBD/S&R flip zones${quasimodo ? `, ${quasimodo.direction} QML @ ${formatAIPricePlain(quasimodo.qmlPrice, symbol)}` : ""}${breakouts.length ? `, ${breakouts[breakouts.length - 1].kind}` : ""}.`,
    summaryAr: `البرايس أكشن والعرض والطلب: ${freshCount} مناطق طازجة${quasimodo ? `، مع QML ${quasimodo.direction === "bullish" ? "صاعد" : "هابط"} عند ${formatAIPricePlain(quasimodo.qmlPrice, symbol)}` : ""}${breakouts.length ? ` واختراق ${breakouts[breakouts.length - 1].kind}` : ""}.`,
  };
}
