import {
  computeATRSeries,
  extractZigZagPivots,
  type SimpleBar,
} from "./elliott-engine";
import { formatAIPricePlain } from "./format";
import type {
  AILiquidityAnalysis,
  AILiquidityEqualLevel,
  AILiquiditySweep,
  AIZone,
} from "./types";

/**
 * Local $0 Liquidity & Order Flow engine:
 * - Equal Highs / Equal Lows (EQH / EQL) liquidity pools
 * - Liquidity sweeps / stop hunts (BSL / SSL wick runs)
 * - FVG & Inverse FVG (IFVG)
 * - Breaker & Mitigation blocks
 * - Premium / Discount 50% equilibrium
 */
export function detectLiquidityAndOrderFlow(
  bars: SimpleBar[],
  symbol?: string
): AILiquidityAnalysis {
  const n = bars.length;
  const lastBar = bars[n - 1];
  if (n < 16 || !lastBar) {
    return {
      equalLevels: [],
      sweeps: [],
      equilibrium: {
        high: lastBar?.high ?? 0,
        low: lastBar?.low ?? 0,
        eq50: lastBar?.close ?? 0,
        zone: "equilibrium",
        timeStart: lastBar?.timestamp ?? 0,
        timeEnd: lastBar?.timestamp ?? 0,
      },
      zones: [],
      direction: "neutral",
      confidence: 50,
      summaryEn: "Insufficient bars for Liquidity & Order Flow scan.",
      summaryAr: "الشموع غير كافية لتحليل السيولة وتدفق الأوامر.",
    };
  }

  const atr = computeATRSeries(bars, 14);
  const pivots = extractZigZagPivots(bars, 1.3);
  const highs = pivots.filter((p) => p.kind === "high");
  const lows = pivots.filter((p) => p.kind === "low");

  // 1. Equal Highs (EQH) & Equal Lows (EQL)
  const equalLevels: AILiquidityEqualLevel[] = [];
  for (let i = Math.max(0, highs.length - 5); i < highs.length; i++) {
    for (let j = i + 1; j < highs.length; j++) {
      const a = highs[i];
      const b = highs[j];
      const curAtr = atr[Math.min(n - 1, b.barIndex)] || b.price * 0.004;
      const diff = Math.abs(a.price - b.price);
      if (diff <= Math.max(curAtr * 0.45, a.price * 0.0025)) {
        const levelPrice = (a.price + b.price) / 2;
        const swept = bars.slice(b.barIndex + 1).some((bar) => bar.high > levelPrice);
        equalLevels.push({
          id: `eqh-${a.barIndex}-${b.barIndex}`,
          kind: "EQH",
          price: levelPrice,
          timeStart: a.timestamp,
          timeEnd: lastBar.timestamp,
          touchCount: 2,
          swept,
        });
      }
    }
  }
  for (let i = Math.max(0, lows.length - 5); i < lows.length; i++) {
    for (let j = i + 1; j < lows.length; j++) {
      const a = lows[i];
      const b = lows[j];
      const curAtr = atr[Math.min(n - 1, b.barIndex)] || b.price * 0.004;
      const diff = Math.abs(a.price - b.price);
      if (diff <= Math.max(curAtr * 0.45, a.price * 0.0025)) {
        const levelPrice = (a.price + b.price) / 2;
        const swept = bars.slice(b.barIndex + 1).some((bar) => bar.low < levelPrice);
        equalLevels.push({
          id: `eql-${a.barIndex}-${b.barIndex}`,
          kind: "EQL",
          price: levelPrice,
          timeStart: a.timestamp,
          timeEnd: lastBar.timestamp,
          touchCount: 2,
          swept,
        });
      }
    }
  }

  // 2. Liquidity Sweeps / Stop Hunts (wick pokes beyond prior pivot, closes back inside)
  const sweeps: AILiquiditySweep[] = [];
  for (const hp of highs.slice(-4)) {
    for (let j = hp.barIndex + 1; j < n; j++) {
      const bar = bars[j];
      if (bar.high > hp.price && bar.close < hp.price) {
        sweeps.push({
          id: `swp-bsl-${hp.barIndex}-${j}`,
          kind: "BSL Sweep",
          direction: "bearish",
          levelPrice: hp.price,
          wickExtreme: bar.high,
          closePrice: bar.close,
          timestamp: bar.timestamp,
        });
        break;
      }
    }
  }
  for (const lp of lows.slice(-4)) {
    for (let j = lp.barIndex + 1; j < n; j++) {
      const bar = bars[j];
      if (bar.low < lp.price && bar.close > lp.price) {
        sweeps.push({
          id: `swp-ssl-${lp.barIndex}-${j}`,
          kind: "SSL Sweep",
          direction: "bullish",
          levelPrice: lp.price,
          wickExtreme: bar.low,
          closePrice: bar.close,
          timestamp: bar.timestamp,
        });
        break;
      }
    }
  }

  // 3. FVG & Inverse FVG (IFVG: filled/violated FVG flipping polarity)
  const zones: AIZone[] = [];
  for (let i = Math.max(2, n - 80); i < n; i++) {
    const a = bars[i - 2];
    const c = bars[i];
    const curAtr = atr[i] || c.close * 0.004;

    // Bullish FVG
    if (c.low > a.high && c.low - a.high > curAtr * 0.18) {
      let inverted = false;
      for (let j = i + 1; j < n; j++) {
        if (bars[j].close < a.high) {
          inverted = true;
          break;
        }
      }
      if (inverted) {
        zones.push({
          id: `ifvg-bear-${c.timestamp}`,
          type: "IFVG",
          patternTag: "IFVG",
          label: "Bearish Inverse FVG (IFVG)",
          price_high: c.low,
          price_low: a.high,
          time_start: a.timestamp,
          time_end: lastBar.timestamp,
          color: "#f43f5e",
          status: "fresh",
          confidence: 80,
          rationale: "Violated bullish FVG flipped into bearish IFVG resistance.",
        });
      } else {
        zones.push({
          id: `liq-fvg-bull-${c.timestamp}`,
          type: "FVG",
          label: "Bullish FVG",
          price_high: c.low,
          price_low: a.high,
          time_start: a.timestamp,
          time_end: lastBar.timestamp,
          color: "#22c55e",
          status: "fresh",
          confidence: 78,
          rationale: "Unfilled bullish fair value gap.",
        });
      }
    } else if (a.low > c.high && a.low - c.high > curAtr * 0.18) {
      let inverted = false;
      for (let j = i + 1; j < n; j++) {
        if (bars[j].close > a.low) {
          inverted = true;
          break;
        }
      }
      if (inverted) {
        zones.push({
          id: `ifvg-bull-${c.timestamp}`,
          type: "IFVG",
          patternTag: "IFVG",
          label: "Bullish Inverse FVG (IFVG)",
          price_high: a.low,
          price_low: c.high,
          time_start: a.timestamp,
          time_end: lastBar.timestamp,
          color: "#10b981",
          status: "fresh",
          confidence: 80,
          rationale: "Reclaimed bearish FVG flipped into bullish IFVG support.",
        });
      } else {
        zones.push({
          id: `liq-fvg-bear-${c.timestamp}`,
          type: "FVG",
          label: "Bearish FVG",
          price_high: a.low,
          price_low: c.high,
          time_start: a.timestamp,
          time_end: lastBar.timestamp,
          color: "#ef4444",
          status: "fresh",
          confidence: 78,
          rationale: "Unfilled bearish fair value gap.",
        });
      }
    }
  }

  // 4. Breaker & Mitigation Blocks (failed OB broken violently -> Breaker; tested/broken OB without sweep -> Mitigation)
  for (let i = Math.max(3, n - 90); i < n - 3; i++) {
    const b0 = bars[i];
    const b1 = bars[i + 1];
    const curAtr = atr[i] || b0.close * 0.005;
    if (b0.close < b0.open && b1.close > b1.open && b1.close - b0.low > curAtr * 1.35) {
      const breakIdx = bars.findIndex((b, j) => j > i + 1 && b.close < b0.low);
      if (breakIdx !== -1) {
        const sweptPriorHigh = bars.slice(i + 1, breakIdx).some((b) => b.high > b0.high * 1.005);
        zones.push({
          id: `${sweptPriorHigh ? "brk" : "mit"}-bear-${b0.timestamp}`,
          type: sweptPriorHigh ? "BREAKER" : "MITIGATION",
          label: sweptPriorHigh ? "Bearish Breaker Block" : "Bearish Mitigation Block",
          price_high: Math.max(b0.open, b0.close),
          price_low: b0.low,
          time_start: b0.timestamp,
          time_end: lastBar.timestamp,
          color: sweptPriorHigh ? "#a855f7" : "#f97316",
          status: bars[n - 1].close > b0.high ? "mitigated" : "fresh",
          confidence: sweptPriorHigh ? 82 : 74,
          rationale: sweptPriorHigh
            ? "Failed bullish OB flipped into bearish Breaker Block after sweeping liquidity."
            : "Failed bullish OB acting as bearish Mitigation Block.",
        });
      }
    } else if (b0.close > b0.open && b1.close < b1.open && b0.high - b1.close > curAtr * 1.35) {
      const breakIdx = bars.findIndex((b, j) => j > i + 1 && b.close > b0.high);
      if (breakIdx !== -1) {
        const sweptPriorLow = bars.slice(i + 1, breakIdx).some((b) => b.low < b0.low * 0.995);
        zones.push({
          id: `${sweptPriorLow ? "brk" : "mit"}-bull-${b0.timestamp}`,
          type: sweptPriorLow ? "BREAKER" : "MITIGATION",
          label: sweptPriorLow ? "Bullish Breaker Block" : "Bullish Mitigation Block",
          price_high: b0.high,
          price_low: Math.min(b0.open, b0.close),
          time_start: b0.timestamp,
          time_end: lastBar.timestamp,
          color: sweptPriorLow ? "#06b6d4" : "#38bdf8",
          status: bars[n - 1].close < b0.low ? "mitigated" : "fresh",
          confidence: sweptPriorLow ? 82 : 74,
          rationale: sweptPriorLow
            ? "Failed bearish OB flipped into bullish Breaker Block after sweeping liquidity."
            : "Failed bearish OB acting as bullish Mitigation Block.",
        });
      }
    }
  }

  // 5. Premium / Discount 50% Equilibrium across active dealing range
  const dealingHigh = Math.max(...bars.map((b) => b.high));
  const dealingLow = Math.min(...bars.map((b) => b.low));
  const eq50 = (dealingHigh + dealingLow) / 2;
  const span = Math.max(1e-9, dealingHigh - dealingLow);
  const posRatio = (lastBar.close - dealingLow) / span;
  const zone: "premium" | "discount" | "equilibrium" =
    posRatio >= 0.53 ? "premium" : posRatio <= 0.47 ? "discount" : "equilibrium";

  zones.sort((a, b) => (b.confidence ?? 0) - (a.confidence ?? 0));
  const topZones = zones.slice(0, 6);
  const topEq = equalLevels.slice(-4);
  const topSweeps = sweeps.slice(-4);

  const recentSweep = topSweeps[topSweeps.length - 1];
  const direction: "bullish" | "bearish" | "neutral" = recentSweep
    ? recentSweep.direction
    : zone === "discount"
      ? "bullish"
      : zone === "premium"
        ? "bearish"
        : "neutral";

  const confidence = Math.min(
    90,
    58 + topEq.length * 4 + topSweeps.length * 7 + (topZones.some((z) => z.type === "IFVG" || z.type === "BREAKER") ? 6 : 0)
  );

  return {
    equalLevels: topEq,
    sweeps: topSweeps,
    equilibrium: {
      high: dealingHigh,
      low: dealingLow,
      eq50,
      zone,
      timeStart: bars[0].timestamp,
      timeEnd: lastBar.timestamp,
    },
    zones: topZones,
    direction,
    confidence,
    summaryEn: `Liquidity & Order Flow: Price in ${zone.toUpperCase()} (50% Eq ${formatAIPricePlain(eq50, symbol)}), ${topEq.length} EQH/EQL pools, ${topSweeps.length} stop-hunt sweeps, ${topZones.length} FVG/IFVG/Breaker zones.`,
    summaryAr: `السيولة وتدفق الأوامر: السعر في منطقة ${zone === "premium" ? "التضخم (Premium)" : zone === "discount" ? "الخصم (Discount)" : "التوازن"} (50% عند ${formatAIPricePlain(eq50, symbol)}) مع ${topEq.length} تجمعات EQH/EQL و${topSweeps.length} عمليات سحب سيولة.`,
  };
}
