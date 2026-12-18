import { computeATRSeries, type SimpleBar } from "./elliott-engine";
import { detectHarmonicPatterns } from "./harmonic-engine";
import { detectLiquidityAndOrderFlow } from "./liquidity-engine";
import { detectPriceActionAndSD } from "./price-action-engine";
import { computeVolumeProfile } from "./volume-profile-engine";
import {
  computeFibLadder,
  detectStructureAndZones,
  evaluateTimeframeSignal,
} from "./structural-engine";
import { formatAIPricePlain } from "./format";
import type { Drawing } from "@/lib/store";
import type { PaperOrder } from "@/lib/paper-trading";
import type { LiveMacroEvent } from "@/lib/market-data";
import type {
  AISetupCandidate,
  AISetupReviewCheck,
  AISetupReviewGrade,
  AISetupReviewResult,
  AITradeSetup,
  MtfTimeframeSignal,
} from "./types";

function normalizeSymbolKey(sym: string): string {
  return sym.split("#")[0].trim().toUpperCase();
}

/**
 * Extract reviewable trade setup candidates from user chart drawings,
 * open/pending paper orders, and (optionally) the active AI trade setup.
 */
export function extractSetupCandidates(params: {
  symbol: string;
  drawings?: Drawing[];
  paperOrders?: PaperOrder[];
  aiSetup?: AITradeSetup | null;
  bars?: SimpleBar[];
}): AISetupCandidate[] {
  const { symbol, drawings = [], paperOrders = [], aiSetup, bars = [] } = params;
  const targetSym = normalizeSymbolKey(symbol);
  const lastClose = bars[bars.length - 1]?.close ?? 0;
  const atr = bars.length >= 2 ? computeATRSeries(bars, 14).slice(-1)[0] || lastClose * 0.015 : lastClose * 0.015;
  const out: AISetupCandidate[] = [];

  // 1. Open or pending paper orders for this symbol
  for (const ord of paperOrders) {
    if (ord.status !== "open" && ord.status !== "pending") continue;
    if (normalizeSymbolKey(ord.symbol) !== targetSym) continue;
    const entry = ord.orderType === "limit" && ord.limitPrice ? ord.limitPrice : ord.entryPrice;
    if (!Number.isFinite(entry) || entry <= 0) continue;
    const isLong = ord.side === "buy";
    const sl =
      ord.sl && Number.isFinite(ord.sl)
        ? ord.sl
        : isLong
          ? entry - Math.max(1e-6, atr * 1.4)
          : entry + Math.max(1e-6, atr * 1.4);
    const tp1 =
      ord.tp && Number.isFinite(ord.tp)
        ? ord.tp
        : isLong
          ? entry + Math.max(1e-6, Math.abs(entry - sl) * 2)
          : entry - Math.max(1e-6, Math.abs(entry - sl) * 2);
    out.push({
      id: `order-${ord.id}`,
      source: "paper-order",
      label: `Paper ${isLong ? "LONG" : "SHORT"} (${ord.status})`,
      direction: isLong ? "long" : "short",
      entry,
      stopLoss: sl,
      tp1,
    });
  }

  // 2. Drawn Long/Short position tools
  for (const d of drawings) {
    if (!d.visible) continue;
    if (d.symbol && normalizeSymbolKey(d.symbol) !== targetSym) continue;
    if (!Array.isArray(d.points) || typeof d.points[0] === "number") continue;
    const pts = d.points as Array<{ timestamp: number; value: number }>;

    if (d.tool === "long-short" && pts.length >= 2) {
      const entry = Number(pts[0]?.value);
      const p1 = Number(pts[1]?.value);
      const p2 = pts[2]?.value !== undefined ? Number(pts[2].value) : undefined;
      if (!Number.isFinite(entry) || !Number.isFinite(p1) || entry <= 0) continue;

      let tp1 = p1;
      let sl: number;
      if (p2 !== undefined && Number.isFinite(p2)) {
        // Handle both standard [entry, tp, sl] and reversed [entry, sl, tp]
        if ((p1 > entry && p2 < entry) || (p1 < entry && p2 > entry)) {
          // If label mentions R:R or AI promoted setup had SL < entry < TP, resolve by which side matches direction
          // Standard longShortPosition overlay uses pts[1] as target, pts[2] as stop
          tp1 = p1;
          sl = p2;
        } else {
          tp1 = p1;
          sl = p2;
        }
      } else {
        const risk = Math.max(1e-6, Math.abs(p1 - entry) * 0.5);
        sl = p1 >= entry ? entry - risk : entry + risk;
      }

      const direction: "long" | "short" = tp1 >= entry ? "long" : "short";
      out.push({
        id: `draw-${d.id}`,
        source: "drawing-long-short",
        label: d.label?.trim() || `Chart ${direction.toUpperCase()} Tool`,
        direction,
        entry,
        stopLoss: sl,
        tp1,
      });
    } else if ((d.tool === "rectangle" || d.tool === "flat-channel") && pts.length >= 2 && lastClose > 0) {
      const hi = Math.max(Number(pts[0].value), Number(pts[1].value));
      const lo = Math.min(Number(pts[0].value), Number(pts[1].value));
      if (!Number.isFinite(hi) || !Number.isFinite(lo) || hi <= lo) continue;
      const mid = (hi + lo) / 2;
      const isLong = lastClose >= mid;
      const risk = Math.max(atr * 0.6, (hi - lo) * 0.65);
      const entry = isLong ? hi : lo;
      const sl = isLong ? lo - risk * 0.35 : hi + risk * 0.35;
      const tp1 = isLong ? entry + Math.abs(entry - sl) * 2.0 : entry - Math.abs(entry - sl) * 2.0;
      out.push({
        id: `zone-${d.id}`,
        source: "drawing-zone",
        label: d.label?.trim() || `Drawn Zone (${formatAIPricePlain(lo, symbol)}–${formatAIPricePlain(hi, symbol)})`,
        direction: isLong ? "long" : "short",
        entry,
        stopLoss: sl,
        tp1,
      });
    }
  }

  // 3. Drawn Horizontal Lines (if >= 2 lines define Entry/SL/TP around current price)
  const hLines = drawings
    .filter((d) => d.visible && (!d.symbol || normalizeSymbolKey(d.symbol) === targetSym) && d.tool === "horizontal-line")
    .map((d) => {
      const pts = d.points as Array<{ timestamp: number; value: number }>;
      return { id: d.id, label: d.label, price: Number(pts?.[0]?.value) };
    })
    .filter((x) => Number.isFinite(x.price) && x.price > 0)
    .sort((a, b) => a.price - b.price);

  if (hLines.length >= 2 && lastClose > 0 && out.length === 0) {
    const below = hLines.filter((l) => l.price <= lastClose);
    const above = hLines.filter((l) => l.price > lastClose);
    if (below.length >= 1 && above.length >= 1) {
      const entry = lastClose;
      const sl = below[below.length - 1].price;
      const tp1 = above[0].price;
      const tp2 = above[1]?.price;
      out.push({
        id: `lines-${below[below.length - 1].id}-${above[0].id}`,
        source: "drawing-line",
        label: "Drawn Horizontal Levels",
        direction: "long",
        entry,
        stopLoss: sl,
        tp1,
        tp2,
      });
    }
  }

  // 4. Optional active AI setup as fallback candidate
  if (aiSetup && out.length === 0) {
    out.push({
      id: `ai-${aiSetup.id}`,
      source: "ai-setup",
      label: `AI ${aiSetup.direction.toUpperCase()} Setup`,
      direction: aiSetup.direction,
      entry: aiSetup.entry,
      stopLoss: aiSetup.stopLoss,
      tp1: aiSetup.tp1,
      tp2: aiSetup.tp2,
    });
  }

  return out;
}

function aggregateHtfBars(bars: SimpleBar[], factor = 4): SimpleBar[] {
  const out: SimpleBar[] = [];
  for (let i = 0; i < bars.length; i += factor) {
    const slice = bars.slice(i, i + factor);
    if (!slice.length) continue;
    out.push({
      timestamp: slice[0].timestamp,
      open: slice[0].open,
      high: Math.max(...slice.map((b) => b.high)),
      low: Math.min(...slice.map((b) => b.low)),
      close: slice[slice.length - 1].close,
      volume: slice.reduce((acc, b) => acc + (b.volume ?? 0), 0),
    });
  }
  return out;
}

function relevantCurrenciesForSymbol(symbol: string): Set<string> {
  const clean = normalizeSymbolKey(symbol).replace("=X", "").replace("=F", "");
  const currencies = new Set<string>(["USD"]);
  const codes = ["USD", "EUR", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD", "EGP", "SAR", "AED"];
  for (const c of codes) {
    if (clean.includes(c)) currencies.add(c);
  }
  return currencies;
}

function scoreToGrade(score: number): AISetupReviewGrade {
  if (score >= 85) return "A";
  if (score >= 72) return "B";
  if (score >= 58) return "C";
  if (score >= 42) return "D";
  return "F";
}

/**
 * Grade a user's drawn setup or open paper order A-F locally across:
 * 1) Higher-timeframe trend alignment
 * 2) Risk/Reward ratio & SL safety (EQH/EQL liquidity pool + 1xATR noise)
 * 3) Entry confluence (OB / FVG / PRZ / S&R / Fib golden pocket)
 * 4) Opposing obstacles before TP1/TP2 (Supply/Demand/OB/nPOC/VAH/VAL)
 * 5) Upcoming high-impact economic calendar risk (gracefully skipped if unavailable)
 */
export function reviewTradeSetup(params: {
  candidate: AISetupCandidate;
  bars: SimpleBar[];
  symbol: string;
  timeframe: string;
  mtfSignals?: MtfTimeframeSignal[];
  calendarEvents?: LiveMacroEvent[];
  nowMs?: number;
}): AISetupReviewResult {
  const { candidate, bars, symbol, timeframe, mtfSignals, calendarEvents, nowMs = Date.now() } = params;
  const windowBars = bars.slice(-220);
  const atrSeries = computeATRSeries(windowBars, 14);
  const lastClose = windowBars[windowBars.length - 1]?.close ?? candidate.entry;
  const atr14 = Math.max(1e-8, atrSeries[atrSeries.length - 1] || lastClose * 0.012);

  const isLong = candidate.direction === "long";
  const riskDist = Math.abs(candidate.entry - candidate.stopLoss);
  const rewardDist = Math.abs(candidate.tp1 - candidate.entry);
  const riskReward = riskDist > 0 ? Number((rewardDist / riskDist).toFixed(2)) : 0;
  const slAtrMultiple = Number((riskDist / atr14).toFixed(2));

  const structRes = detectStructureAndZones(windowBars);
  const fibRes = computeFibLadder(windowBars);
  const harmRes = detectHarmonicPatterns(windowBars, symbol);
  const paRes = detectPriceActionAndSD(windowBars, symbol);
  const liqRes = detectLiquidityAndOrderFlow(windowBars, symbol);
  const vpRes = computeVolumeProfile(windowBars, symbol);

  const checks: AISetupReviewCheck[] = [];
  const checklistEn: string[] = [];
  const checklistAr: string[] = [];

  // 1. Higher-timeframe trend alignment (20 pts)
  let htfBull = 0;
  let htfBear = 0;
  let htfSourceEn = "";
  let htfSourceAr = "";
  if (mtfSignals && mtfSignals.length > 0) {
    const higher = mtfSignals.slice(-2);
    for (const s of higher) {
      if (s.bias === "bullish") htfBull++;
      else if (s.bias === "bearish") htfBear++;
    }
    htfSourceEn = higher.map((s) => `${s.timeframe}:${s.bias}`).join(", ");
    htfSourceAr = htfSourceEn;
  } else {
    const htfBars = aggregateHtfBars(windowBars, 4);
    const htfSig = htfBars.length >= 12 ? evaluateTimeframeSignal(`4×${timeframe}`, htfBars) : null;
    if (htfSig) {
      if (htfSig.bias === "bullish") htfBull = 2;
      else if (htfSig.bias === "bearish") htfBear = 2;
      htfSourceEn = `HTF EMA/BOS (${htfSig.bias})`;
      htfSourceAr = `اتجاه الإطار الأعلى (${htfSig.bias === "bullish" ? "صاعد" : htfSig.bias === "bearish" ? "هابط" : "محايد"})`;
    } else {
      if (structRes.trend === "bullish") htfBull = 1;
      else if (structRes.trend === "bearish") htfBear = 1;
      htfSourceEn = `Structural swing (${structRes.trend})`;
      htfSourceAr = `الاتجاه الهيكلي (${structRes.trend})`;
    }
  }
  const alignedHtf = (isLong && htfBull > htfBear) || (!isLong && htfBear > htfBull);
  const counterHtf = (isLong && htfBear > htfBull) || (!isLong && htfBull > htfBear);
  const htfScore = alignedHtf ? 20 : counterHtf ? 5 : 12;
  checks.push({
    id: "htf-trend",
    category: "htf_trend",
    status: alignedHtf ? "pass" : counterHtf ? "fail" : "warn",
    score: htfScore,
    maxScore: 20,
    titleEn: "HTF Trend Alignment",
    titleAr: "توافق الاتجاه على الإطار الأعلى",
    detailEn: alignedHtf
      ? `${candidate.direction.toUpperCase()} aligns with HTF bias (${htfSourceEn}).`
      : counterHtf
        ? `Counter-trend ${candidate.direction.toUpperCase()} against HTF bias (${htfSourceEn}).`
        : `HTF trend is neutral/mixed (${htfSourceEn}).`,
    detailAr: alignedHtf
      ? `الصفقة متوافقة مع اتجاه الإطار الأعلى (${htfSourceAr}).`
      : counterHtf
        ? `تحذير: الصفقة عكس اتجاه الإطار الأعلى (${htfSourceAr}).`
        : `اتجاه الإطار الأعلى محايد (${htfSourceAr}).`,
  });
  if (counterHtf) {
    checklistEn.push("Counter-trend trade: scale down risk (0.5%) or wait for HTF CHoCH confirmation.");
    checklistAr.push("صفقة عكس الاتجاه العام: قلّل المخاطرة (0.5%) أو انتظر تأكيد كسر هيكل CHoCH.");
  }

  // 2. Risk/Reward & SL Safety: 1xATR noise + EQH/EQL liquidity pool check (25 pts)
  const insideAtrNoise = slAtrMultiple < 1.0;
  const poolTolerance = Math.max(atr14 * 0.5, candidate.stopLoss * 0.0035);
  const slLiquidityTrap = liqRes.equalLevels.find((eq) => {
    const relevantKind = isLong ? eq.kind === "EQL" : eq.kind === "EQH";
    if (!relevantKind) return false;
    // Trap if SL sits right inside/at the EQH/EQL pool or just shy of it
    return Math.abs(candidate.stopLoss - eq.price) <= poolTolerance || (isLong ? candidate.stopLoss > eq.price && candidate.stopLoss - eq.price <= atr14 * 0.6 : candidate.stopLoss < eq.price && eq.price - candidate.stopLoss <= atr14 * 0.6);
  });
  const slWrongSide = isLong
    ? candidate.stopLoss >= candidate.entry || candidate.tp1 <= candidate.entry
    : candidate.stopLoss <= candidate.entry || candidate.tp1 >= candidate.entry;

  let rrScore = 25;
  if (slWrongSide) rrScore = 0;
  else {
    if (riskReward < 1.2) rrScore -= 12;
    else if (riskReward < 1.8) rrScore -= 5;
    if (insideAtrNoise) rrScore -= 8;
    if (slLiquidityTrap) rrScore -= 8;
    rrScore = Math.max(0, rrScore);
  }

  const slWarningsEn: string[] = [];
  const slWarningsAr: string[] = [];
  if (slWrongSide) {
    slWarningsEn.push("SL or TP is on the invalid side of entry.");
    slWarningsAr.push("وقف الخسارة أو الهدف في اتجاه خاطئ بالنسبة للدخول.");
  }
  if (insideAtrNoise) {
    slWarningsEn.push(`SL is inside 1×ATR noise (${slAtrMultiple}×ATR < 1.0×ATR)`);
    slWarningsAr.push(`وقف الخسارة داخل ضوضاء 1×ATR (${slAtrMultiple}×ATR)`);
    const safeSl = isLong ? candidate.entry - atr14 * 1.2 : candidate.entry + atr14 * 1.2;
    checklistEn.push(`Widen Stop Loss beyond 1×ATR noise toward ${formatAIPricePlain(safeSl, symbol)}.`);
    checklistAr.push(`وسّع وقف الخسارة خارج نطاق 1×ATR نحو ${formatAIPricePlain(safeSl, symbol)}.`);
  }
  if (slLiquidityTrap) {
    slWarningsEn.push(`SL sits inside ${slLiquidityTrap.kind} liquidity pool @ ${formatAIPricePlain(slLiquidityTrap.price, symbol)}`);
    slWarningsAr.push(`وقف الخسارة يقع داخل مجمع سيولة ${slLiquidityTrap.kind} عند ${formatAIPricePlain(slLiquidityTrap.price, symbol)}`);
    const clearedSl = isLong
      ? slLiquidityTrap.price - atr14 * 0.45
      : slLiquidityTrap.price + atr14 * 0.45;
    checklistEn.push(`Place SL safely beyond the ${slLiquidityTrap.kind} sweep zone (${formatAIPricePlain(clearedSl, symbol)}).`);
    checklistAr.push(`انقل وقف الخسارة لما بعد منطقة سيولة ${slLiquidityTrap.kind} (${formatAIPricePlain(clearedSl, symbol)}).`);
  }
  if (riskReward < 1.5 && !slWrongSide) {
    checklistEn.push(`Improve R:R from 1:${riskReward} to at least 1:2.0 by refining entry or extending TP.`);
    checklistAr.push(`حسّن نسبة العائد للمخاطرة من 1:${riskReward} إلى 1:2.0 على الأقل.`);
  }

  checks.push({
    id: "rr-sl-safety",
    category: "rr_sl_safety",
    status: rrScore >= 19 ? "pass" : rrScore >= 11 ? "warn" : "fail",
    score: rrScore,
    maxScore: 25,
    titleEn: "R:R & Stop-Loss Safety",
    titleAr: "العائد للمخاطرة وأمان الوقف",
    detailEn:
      slWarningsEn.length > 0
        ? `R:R 1:${riskReward} · ${slWarningsEn.join("; ")}.`
        : `Healthy R:R 1:${riskReward} and SL clears 1×ATR (${slAtrMultiple}×ATR) & EQH/EQL pools.`,
    detailAr:
      slWarningsAr.length > 0
        ? `العائد 1:${riskReward} · ${slWarningsAr.join("؛ ")}.`
        : `نسبة عائد جيدة 1:${riskReward} والوقف بعيد عن ضوضاء 1×ATR ومجمعات EQH/EQL.`,
  });

  // 3. Entry Confluence: OB / FVG / PRZ / S&R / Fib Golden Pocket (25 pts)
  const confluenceTol = atr14 * 0.55;
  const confluencesEn: string[] = [];
  const confluencesAr: string[] = [];

  const allZones = [...structRes.zones, ...paRes.zones, ...liqRes.zones];
  for (const z of allZones) {
    const insideOrNear =
      candidate.entry >= z.price_low - confluenceTol && candidate.entry <= z.price_high + confluenceTol;
    if (!insideOrNear) continue;
    const tag = `${z.type}`;
    if (!confluencesEn.includes(tag)) {
      confluencesEn.push(tag);
      confluencesAr.push(tag);
    }
  }
  const gpLevels = fibRes.levels.filter((f) => f.isGolden);
  if (gpLevels.length === 2) {
    const gpLow = Math.min(gpLevels[0].price, gpLevels[1].price);
    const gpHigh = Math.max(gpLevels[0].price, gpLevels[1].price);
    if (candidate.entry >= gpLow - confluenceTol && candidate.entry <= gpHigh + confluenceTol) {
      confluencesEn.push("Fib Golden Pocket (61.8–78.6%)");
      confluencesAr.push("الجيب الذهبي فيبوناتشي (61.8–78.6%)");
    }
  }
  if (harmRes.primary) {
    const prz = harmRes.primary.prz;
    if (candidate.entry >= prz.low - confluenceTol && candidate.entry <= prz.high + confluenceTol) {
      confluencesEn.push(`${harmRes.primary.pattern} PRZ`);
      confluencesAr.push(`منطقة انعكاس ${harmRes.primary.patternAr} PRZ`);
    }
  }

  const confScore = confluencesEn.length >= 2 ? 25 : confluencesEn.length === 1 ? 17 : 6;
  if (confluencesEn.length === 0) {
    checklistEn.push("Entry lacks structural confluence; consider waiting for a pullback into an OB, FVG, PRZ, or Golden Pocket.");
    checklistAr.push("نقطة الدخول تفتقر للتأكيد الهيكلي؛ انتظر إعادة اختبار OB أو FVG أو PRZ أو الجيب الذهبي.");
  }
  checks.push({
    id: "entry-confluence",
    category: "entry_confluence",
    status: confScore >= 20 ? "pass" : confScore >= 14 ? "warn" : "fail",
    score: confScore,
    maxScore: 25,
    titleEn: "Entry Confluence",
    titleAr: "تطابق منطقة الدخول",
    detailEn:
      confluencesEn.length > 0
        ? `Entry aligns with: ${confluencesEn.join(", ")}.`
        : "Entry sits in open space without OB, FVG, PRZ, S&R, or Golden Pocket confluence.",
    detailAr:
      confluencesAr.length > 0
        ? `الدخول مدعوم بـ: ${confluencesAr.join("، ")}.`
        : "الدخول في منطقة مكشوفة دون تطابق مع OB أو FVG أو PRZ أو دعم/مقاومة.",
  });

  // 4. Opposing Obstacles before TP1 / TP2 (20 pts)
  const pathLow = Math.min(candidate.entry, candidate.tp2 ?? candidate.tp1);
  const pathHigh = Math.max(candidate.entry, candidate.tp2 ?? candidate.tp1);
  const obstaclesEn: string[] = [];
  const obstaclesAr: string[] = [];

  for (const z of allZones) {
    if (z.status === "mitigated") continue;
    const isOpposing = isLong
      ? z.type === "SUPPLY" || (z.type === "OB" && z.price_low > candidate.entry) || z.type === "SR"
      : z.type === "DEMAND" || (z.type === "OB" && z.price_high < candidate.entry) || z.type === "SR";
    if (!isOpposing) continue;
    const mid = (z.price_high + z.price_low) / 2;
    const strictlyBetween = isLong
      ? mid > candidate.entry + atr14 * 0.3 && mid < pathHigh - atr14 * 0.15
      : mid < candidate.entry - atr14 * 0.3 && mid > pathLow + atr14 * 0.15;
    if (strictlyBetween) {
      obstaclesEn.push(`${z.type} @ ${formatAIPricePlain(mid, symbol)}`);
      obstaclesAr.push(`${z.type} عند ${formatAIPricePlain(mid, symbol)}`);
    }
  }

  if (vpRes) {
    const vpLevels: Array<{ label: string; price: number }> = [
      ...vpRes.npocs.map((p) => ({ label: "nPOC", price: p })),
      { label: isLong ? "VAH" : "VAL", price: isLong ? vpRes.vah : vpRes.val },
    ];
    for (const lv of vpLevels) {
      const strictlyBetween = isLong
        ? lv.price > candidate.entry + atr14 * 0.3 && lv.price < pathHigh - atr14 * 0.15
        : lv.price < candidate.entry - atr14 * 0.3 && lv.price > pathLow + atr14 * 0.15;
      if (strictlyBetween) {
        obstaclesEn.push(`${lv.label} @ ${formatAIPricePlain(lv.price, symbol)}`);
        obstaclesAr.push(`${lv.label} عند ${formatAIPricePlain(lv.price, symbol)}`);
      }
    }
  }

  const uniqueObstaclesEn = Array.from(new Set(obstaclesEn)).slice(0, 3);
  const uniqueObstaclesAr = Array.from(new Set(obstaclesAr)).slice(0, 3);
  const obsScore = uniqueObstaclesEn.length === 0 ? 20 : uniqueObstaclesEn.length === 1 ? 12 : 5;
  if (uniqueObstaclesEn.length > 0) {
    checklistEn.push(`Take partial profit or tighten TP1 ahead of opposing barrier: ${uniqueObstaclesEn[0]}.`);
    checklistAr.push(`اجنِ جزءاً من الربح أو قرّب TP1 قبل العائق السعري: ${uniqueObstaclesAr[0]}.`);
  }
  checks.push({
    id: "opposing-obstacles",
    category: "obstacles",
    status: obsScore >= 18 ? "pass" : obsScore >= 10 ? "warn" : "fail",
    score: obsScore,
    maxScore: 20,
    titleEn: "Path Obstacles Before TP",
    titleAr: "العوائق قبل جني الأرباح",
    detailEn:
      uniqueObstaclesEn.length === 0
        ? "Clear path to TP1 without major unmitigated supply/demand, nPOC, or VAH/VAL barriers."
        : `Opposing barriers before TP: ${uniqueObstaclesEn.join(" · ")}.`,
    detailAr:
      uniqueObstaclesAr.length === 0
        ? "المسار نحو الهدف خالٍ من عوائق العرض/الطلب أو nPOC أو VAH/VAL."
        : `توجد عوائق قبل الهدف: ${uniqueObstaclesAr.join(" · ")}.`,
  });

  // 5. Upcoming High-Impact Economic Calendar Risk (10 pts, gracefully skipped if empty)
  const hasCalendarData = Array.isArray(calendarEvents) && calendarEvents.length > 0;
  let calScore = 10;
  if (!hasCalendarData) {
    checks.push({
      id: "calendar-risk",
      category: "calendar_risk",
      status: "skipped",
      score: 0,
      maxScore: 0,
      titleEn: "Macro Calendar Event Risk",
      titleAr: "مخاطر الأخبار الاقتصادية",
      detailEn: "Calendar feed unavailable offline; macro event check skipped without penalty.",
      detailAr: "تغذية المفكرة غير متوفرة حالياً؛ تم تخطي الفحص دون خصم نقاط.",
    });
  } else {
    const relCcy = relevantCurrenciesForSymbol(symbol);
    const horizonMs = 24 * 3_600_000;
    const highRiskEvents = calendarEvents.filter(
      (ev) =>
        ev.impact === "high" &&
        ev.dateMs >= nowMs - 15 * 60_000 &&
        ev.dateMs <= nowMs + horizonMs &&
        (relCcy.has(ev.currency.toUpperCase()) || ev.currency.toUpperCase() === "USD")
    );
    calScore = highRiskEvents.length === 0 ? 10 : highRiskEvents.length === 1 ? 4 : 1;
    if (highRiskEvents.length > 0) {
      const nearest = [...highRiskEvents].sort((a, b) => a.dateMs - b.dateMs)[0];
      const hrs = Math.max(0, Math.round((nearest.dateMs - nowMs) / 3_600_000));
      checklistEn.push(`High-impact event "${nearest.titleEn}" in ~${hrs}h: reduce leverage or protect stops.`);
      checklistAr.push(`حدث اقتصادي قوي "${nearest.titleAr}" خلال ~${hrs} ساعة: خفّض الرافعة واحمِ الوقف.`);
      checks.push({
        id: "calendar-risk",
        category: "calendar_risk",
        status: "warn",
        score: calScore,
        maxScore: 10,
        titleEn: "Macro Calendar Event Risk",
        titleAr: "مخاطر الأخبار الاقتصادية",
        detailEn: `${highRiskEvents.length} high-impact release(s) within 24h (next: ${nearest.currency} ${nearest.titleEn} in ~${hrs}h).`,
        detailAr: `${highRiskEvents.length} خبر عالي التأثير خلال 24 ساعة (أقربها: ${nearest.currency} ${nearest.titleAr}).`,
      });
    } else {
      checks.push({
        id: "calendar-risk",
        category: "calendar_risk",
        status: "pass",
        score: calScore,
        maxScore: 10,
        titleEn: "Macro Calendar Event Risk",
        titleAr: "مخاطر الأخبار الاقتصادية",
        detailEn: "No high-impact macro releases scheduled for this asset within 24h.",
        detailAr: "لا توجد أخبار اقتصادية عالية التأثير خلال الـ 24 ساعة القادمة.",
      });
    }
  }

  const earned = checks.reduce((acc, c) => acc + c.score, 0);
  const possible = Math.max(1, checks.reduce((acc, c) => acc + c.maxScore, 0));
  const score = Math.max(0, Math.min(100, Math.round((earned / possible) * 100)));
  const grade = scoreToGrade(score);

  if (checklistEn.length === 0) {
    checklistEn.push("Setup meets all structural criteria; execute with disciplined 1% risk sizing.");
    checklistAr.push("الصفقة مستوفية للمعايير الهيكلية؛ التزم بإدارة رأس المال (1% مخاطرة).");
  }

  const summaryEn = `Grade ${grade} (${score}/100) · ${candidate.direction.toUpperCase()} R:R 1:${riskReward} · SL ${slAtrMultiple}×ATR.`;
  const summaryAr = `التقييم ${grade} (${score}/100) · ${isLong ? "شراء" : "بيع"} عائد 1:${riskReward} · الوقف ${slAtrMultiple}×ATR.`;

  return {
    candidate,
    grade,
    score,
    riskReward,
    atr14,
    slAtrMultiple,
    checks,
    checklistEn,
    checklistAr,
    summaryEn,
    summaryAr,
  };
}
