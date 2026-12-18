import { detectElliottWaves, type SimpleBar } from "./elliott-engine";
import { detectHarmonicPatterns } from "./harmonic-engine";
import { detectWyckoffStructure } from "./wyckoff-engine";
import { detectPriceActionAndSD } from "./price-action-engine";
import { detectLiquidityAndOrderFlow } from "./liquidity-engine";
import { detectDivergences } from "./divergence-engine";
import { computeVolumeProfile } from "./volume-profile-engine";
import { analyzeGannCycles, classifyMarketRegime } from "./regime-gann-engine";
import {
  computeFibLadder,
  detectPatternsAndCandles,
  detectStructureAndZones,
} from "./structural-engine";
import { formatAIPricePlain } from "./format";
import type {
  AIConsensusConflict,
  AIConsensusReport,
  AIConsensusSchoolVote,
  AISchool,
} from "./types";

export const CONSENSUS_SCHOOLS: readonly AISchool[] = [
  "elliott",
  "harmonic",
  "wyckoff",
  "patterns",
  "price_action",
  "liquidity",
  "divergence",
  "volume_profile",
  "smc",
  "ict",
  "fibonacci",
  "sr",
  "regime",
  "gann_cycles",
] as const;

const SCHOOL_LABELS: Record<string, { en: string; ar: string }> = {
  elliott: { en: "Elliott", ar: "إليوت" },
  harmonic: { en: "Harmonic", ar: "هارمونيك" },
  wyckoff: { en: "Wyckoff", ar: "وايكوف" },
  patterns: { en: "Patterns", ar: "النماذج" },
  price_action: { en: "Price Action", ar: "برايس أكشن" },
  liquidity: { en: "Liquidity", ar: "السيولة" },
  divergence: { en: "Divergence", ar: "الدايفرجنس" },
  volume_profile: { en: "Vol Profile", ar: "بروفايل الحجم" },
  smc: { en: "SMC", ar: "SMC" },
  ict: { en: "ICT", ar: "ICT" },
  fibonacci: { en: "Fibonacci", ar: "فيبوناتشي" },
  sr: { en: "S/R", ar: "دعم/مقاومة" },
  regime: { en: "Regime", ar: "نظام السوق" },
  gann_cycles: { en: "Gann Cycles", ar: "جان/الدورات" },
};

function nowMsPrecise(): number {
  if (typeof performance !== "undefined" && typeof performance.now === "function") {
    return performance.now();
  }
  return Date.now();
}

/**
 * Evaluate enabled analysis schools locally (<100ms) and synthesize a
 * Bullish / Bearish / Neutral consensus scorecard with explicit conflicts.
 */
export function runMultiSchoolConsensus(
  bars: SimpleBar[],
  symbol: string,
  timeframe: string,
  enabledSchools?: readonly AISchool[]
): AIConsensusReport {
  const t0 = nowMsPrecise();
  const windowBars = bars.slice(-220);
  const activeSet = new Set<AISchool>(
    enabledSchools && enabledSchools.length > 0
      ? enabledSchools.filter((s) => CONSENSUS_SCHOOLS.includes(s))
      : CONSENSUS_SCHOOLS
  );
  if (activeSet.size === 0) {
    for (const s of CONSENSUS_SCHOOLS) activeSet.add(s);
  }

  const lastClose = windowBars[windowBars.length - 1]?.close ?? 0;

  // Shared structure / fib computation (runs once)
  const needStructure =
    activeSet.has("smc") ||
    activeSet.has("ict") ||
    activeSet.has("sr") ||
    activeSet.has("patterns");
  const structRes = needStructure
    ? detectStructureAndZones(windowBars)
    : { zones: [], breaks: [], trend: "neutral" as const };

  const needFib = activeSet.has("fibonacci") || activeSet.has("ict");
  const fibRes = needFib
    ? computeFibLadder(windowBars)
    : { levels: [], oteZone: null, trend: "bullish" as const };

  const elliottRes = activeSet.has("elliott")
    ? detectElliottWaves(windowBars, symbol)
    : { primary: null, alternate: null };
  const harmonicRes = activeSet.has("harmonic")
    ? detectHarmonicPatterns(windowBars, symbol)
    : { primary: null, alternate: null, patterns: [] };
  const wyckoffRes = activeSet.has("wyckoff")
    ? detectWyckoffStructure(windowBars, symbol)
    : null;
  const patternRes = activeSet.has("patterns")
    ? detectPatternsAndCandles(windowBars, structRes.zones)
    : { chartPatterns: [], candleConfirmations: [] };
  const paRes = activeSet.has("price_action")
    ? detectPriceActionAndSD(windowBars, symbol)
    : null;
  const liqRes = activeSet.has("liquidity")
    ? detectLiquidityAndOrderFlow(windowBars, symbol)
    : null;
  const divRes = activeSet.has("divergence")
    ? detectDivergences(windowBars, symbol)
    : [];
  const vpRes = activeSet.has("volume_profile")
    ? computeVolumeProfile(windowBars, symbol)
    : null;
  const regimeRes = activeSet.has("regime")
    ? classifyMarketRegime(windowBars)
    : null;
  const gannRes = activeSet.has("gann_cycles")
    ? analyzeGannCycles(windowBars, symbol)
    : null;

  const votes: AIConsensusSchoolVote[] = [];
  const pushVote = (
    school: AISchool,
    bias: "bullish" | "bearish" | "neutral",
    confidence: number,
    signalEn: string,
    signalAr: string
  ) => {
    const lbl = SCHOOL_LABELS[school] ?? { en: school, ar: school };
    votes.push({
      school,
      labelEn: lbl.en,
      labelAr: lbl.ar,
      bias,
      confidence: Math.max(25, Math.min(98, Math.round(confidence))),
      signalEn,
      signalAr,
    });
  };

  if (activeSet.has("elliott")) {
    const pw = elliottRes.primary;
    const b = pw ? (pw.actionableBias ?? pw.direction) : "neutral";
    pushVote(
      "elliott",
      b,
      pw ? pw.confidence : 45,
      pw ? `${b === "bullish" ? "Bullish" : "Bearish"} ${pw.degree} ${pw.activeWave}` : "No qualified wave",
      pw ? `إليوت ${b === "bullish" ? "صاعد" : "هابط"} (${pw.activeWave})` : "لا يوجد عد موجي مؤهل"
    );
  }

  if (activeSet.has("harmonic")) {
    const ph = harmonicRes.primary;
    const b = ph ? ph.direction : "neutral";
    pushVote(
      "harmonic",
      b,
      ph ? ph.accuracyScore : 45,
      ph
        ? `${ph.direction === "bullish" ? "Bullish" : "Bearish"} ${ph.pattern} at PRZ`
        : "No harmonic pattern",
      ph
        ? `${ph.patternAr} ${ph.direction === "bullish" ? "صاعد" : "هابط"} عند PRZ`
        : "لا يوجد نموذج توافقي"
    );
  }

  if (activeSet.has("wyckoff")) {
    const wy = wyckoffRes;
    const b = wy ? wy.direction : "neutral";
    pushVote(
      "wyckoff",
      b,
      wy ? wy.confidence : 45,
      wy ? `${wy.schematic} Phase ${wy.phase}` : "No Wyckoff range",
      wy ? `وايكوف ${wy.schematic} مرحلة ${wy.phase}` : "لا يوجد نطاق وايكوف"
    );
  }

  if (activeSet.has("patterns")) {
    const top = patternRes.chartPatterns[0];
    const b = top ? top.bias : "neutral";
    pushVote(
      "patterns",
      b,
      top ? top.confidence : 45,
      top ? `${top.name}` : "No classical pattern",
      top ? `${top.nameAr}` : "لا يوجد نموذج كلاسيكي"
    );
  }

  if (activeSet.has("price_action")) {
    const pa = paRes;
    const b = pa ? pa.direction : "neutral";
    pushVote(
      "price_action",
      b,
      pa ? pa.confidence : 45,
      pa?.quasimodo
        ? `${pa.quasimodo.direction === "bullish" ? "Bullish" : "Bearish"} QML`
        : pa
          ? `${pa.zones.length} S&D zones`
          : "Neutral S&D",
      pa?.quasimodo
        ? `كوازيمودو ${pa.quasimodo.direction === "bullish" ? "صاعد" : "هابط"}`
        : pa
          ? `${pa.zones.length} مناطق عرض/طلب`
          : "حياد برايس أكشن"
    );
  }

  if (activeSet.has("liquidity")) {
    const liq = liqRes;
    const b = liq ? liq.direction : "neutral";
    const sweep = liq?.sweeps[liq.sweeps.length - 1];
    pushVote(
      "liquidity",
      b,
      liq ? liq.confidence : 45,
      sweep ? `${sweep.kind} (${liq?.equilibrium.zone})` : liq ? `${liq.equilibrium.zone} zone` : "Neutral flow",
      sweep ? `${sweep.kind}` : liq ? `منطقة ${liq.equilibrium.zone}` : "تدفق سيولة محايد"
    );
  }

  if (activeSet.has("divergence")) {
    const topDiv = divRes[0];
    const b = topDiv ? topDiv.direction : "neutral";
    pushVote(
      "divergence",
      b,
      topDiv ? topDiv.confidence : 45,
      topDiv ? `${topDiv.direction === "bullish" ? "Bullish" : "Bearish"} ${topDiv.indicator} div` : "No divergence",
      topDiv ? `دايفرجنس ${topDiv.indicator} ${topDiv.direction === "bullish" ? "صاعد" : "هابط"}` : "لا يوجد دايفرجنس"
    );
  }

  if (activeSet.has("volume_profile")) {
    const vp = vpRes;
    const b = vp ? vp.direction : "neutral";
    pushVote(
      "volume_profile",
      b,
      vp ? vp.confidence : 45,
      vp ? `POC ${formatAIPricePlain(vp.poc, symbol)} (${vp.pricePosition})` : "Insufficient volume",
      vp ? `POC ${formatAIPricePlain(vp.poc, symbol)}` : "بيانات حجم غير كافية"
    );
  }

  if (activeSet.has("smc")) {
    const lastBrk = structRes.breaks[structRes.breaks.length - 1];
    const smcZones = structRes.zones.filter((z) => z.type === "OB" || z.type === "SUPPLY" || z.type === "DEMAND");
    const b = lastBrk ? lastBrk.direction : structRes.trend;
    const conf = lastBrk ? 74 + Math.min(14, smcZones.length * 4) : 56;
    pushVote(
      "smc",
      b,
      conf,
      lastBrk ? `${b === "bullish" ? "Bullish" : "Bearish"} ${lastBrk.kind}` : `${smcZones.length} Order Blocks`,
      lastBrk ? `${lastBrk.kind} ${b === "bullish" ? "صاعد" : "هابط"}` : `${smcZones.length} كتل أوامر`
    );
  }

  if (activeSet.has("ict")) {
    const lastBrk = structRes.breaks[structRes.breaks.length - 1];
    const fvgCount = structRes.zones.filter((z) => z.type === "FVG" || z.type === "OB" || z.type === "LIQ").length;
    const b = lastBrk ? lastBrk.direction : structRes.trend;
    const conf = (fibRes.oteZone ? 68 : 60) + Math.min(18, fvgCount * 4);
    pushVote(
      "ict",
      b,
      conf,
      lastBrk ? `${lastBrk.kind} + ${fvgCount} FVG/OB` : `${fvgCount} FVG/OTE zones`,
      lastBrk ? `${lastBrk.kind} مع ${fvgCount} فجوات` : `${fvgCount} مناطق FVG/OTE`
    );
  }

  if (activeSet.has("fibonacci")) {
    const gp = fibRes.levels.filter((f) => f.isGolden);
    const inGolden =
      gp.length === 2 &&
      lastClose >= Math.min(gp[0].price, gp[1].price) * 0.995 &&
      lastClose <= Math.max(gp[0].price, gp[1].price) * 1.005;
    const b = fibRes.levels.length > 0 ? fibRes.trend : "neutral";
    pushVote(
      "fibonacci",
      b,
      inGolden ? 80 : fibRes.levels.length > 0 ? 64 : 45,
      inGolden ? "At Golden Pocket (61.8–78.6%)" : `${b === "bullish" ? "Bullish" : "Bearish"} Fib swing`,
      inGolden ? "في الجيب الذهبي (61.8–78.6%)" : `موجة فيبوناتشي ${b === "bullish" ? "صاعدة" : "هابطة"}`
    );
  }

  if (activeSet.has("sr")) {
    const srZones = structRes.zones.filter((z) => z.type === "SR");
    const nearSupport = srZones.find((z) => lastClose >= z.price_low && lastClose <= z.price_high * 1.008);
    const nearRes = srZones.find((z) => lastClose <= z.price_high && lastClose >= z.price_low * 0.992);
    const b: "bullish" | "bearish" | "neutral" = nearSupport
      ? "bullish"
      : nearRes
        ? "bearish"
        : structRes.trend;
    pushVote(
      "sr",
      b,
      nearSupport || nearRes ? 72 : srZones.length > 0 ? 60 : 48,
      nearSupport ? "Testing S/R support" : nearRes ? "Testing S/R resistance" : `${srZones.length} S/R levels`,
      nearSupport ? "اختبار دعم" : nearRes ? "اختبار مقاومة" : `${srZones.length} مستويات دعم/مقاومة`
    );
  }

  if (activeSet.has("regime")) {
    const rg = regimeRes;
    const b: "bullish" | "bearish" | "neutral" =
      rg?.regime === "trending_up"
        ? "bullish"
        : rg?.regime === "trending_down"
          ? "bearish"
          : "neutral";
    pushVote(
      "regime",
      b,
      rg ? rg.confidence : 50,
      rg ? `${rg.labelEn} (ADX ${rg.adx14})` : "Neutral regime",
      rg ? `${rg.labelAr} (ADX ${rg.adx14})` : "نظام محايد"
    );
  }

  if (activeSet.has("gann_cycles")) {
    const gc = gannRes;
    const b = gc ? gc.direction : "neutral";
    pushVote(
      "gann_cycles",
      b,
      gc ? gc.confidence : 45,
      gc ? `${gc.dominantCycleBars}b cycle turn` : "No dominant cycle",
      gc ? `دورة ${gc.dominantCycleBars} شمعة` : "لا توجد دورة مهيمنة"
    );
  }

  let bullishCount = 0;
  let bearishCount = 0;
  let neutralCount = 0;
  let bullWeight = 0;
  let bearWeight = 0;
  let neutWeight = 0;

  for (const v of votes) {
    if (v.bias === "bullish") {
      bullishCount++;
      bullWeight += v.confidence;
    } else if (v.bias === "bearish") {
      bearishCount++;
      bearWeight += v.confidence;
    } else {
      neutralCount++;
      neutWeight += v.confidence;
    }
  }

  const totalWeight = Math.max(1, bullWeight + bearWeight + neutWeight);
  const bullishWeightPct = Math.round((bullWeight / totalWeight) * 100);
  const bearishWeightPct = Math.round((bearWeight / totalWeight) * 100);
  const neutralWeightPct = Math.max(0, 100 - bullishWeightPct - bearishWeightPct);

  const overallBias: "bullish" | "bearish" | "neutral" =
    bullWeight > bearWeight * 1.12 && bullishCount >= bearishCount
      ? "bullish"
      : bearWeight > bullWeight * 1.12 && bearishCount >= bullishCount
        ? "bearish"
        : bullishCount > bearishCount + 1
          ? "bullish"
          : bearishCount > bullishCount + 1
            ? "bearish"
            : "neutral";

  const dominantPct =
    overallBias === "bullish"
      ? bullishWeightPct
      : overallBias === "bearish"
        ? bearishWeightPct
        : Math.max(bullishWeightPct, bearishWeightPct, neutralWeightPct);

  // Surface explicit high-conviction conflicts
  const bulls = votes
    .filter((v) => v.bias === "bullish" && v.confidence >= 55)
    .sort((a, b) => b.confidence - a.confidence);
  const bears = votes
    .filter((v) => v.bias === "bearish" && v.confidence >= 55)
    .sort((a, b) => b.confidence - a.confidence);

  const conflicts: AIConsensusConflict[] = [];
  const usedPairs = new Set<string>();
  for (const bull of bulls.slice(0, 3)) {
    for (const bear of bears.slice(0, 3)) {
      const pairKey = `${bull.school}:${bear.school}`;
      if (usedPairs.has(pairKey)) continue;
      usedPairs.add(pairKey);
      const avgConf = (bull.confidence + bear.confidence) / 2;
      conflicts.push({
        id: `conflict-${bull.school}-${bear.school}`,
        bullishSchool: bull.school,
        bearishSchool: bear.school,
        titleEn: `${bull.labelEn} ${bull.signalEn} vs. ${bear.labelEn} ${bear.signalEn}`,
        titleAr: `${bull.labelAr} (${bull.signalAr}) مقابل ${bear.labelAr} (${bear.signalAr})`,
        severity: avgConf >= 70 ? "high" : "medium",
      });
    }
  }
  conflicts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === "high" ? -1 : 1));

  const elapsedMs = Number((nowMsPrecise() - t0).toFixed(2));

  return {
    symbol,
    timeframe,
    overallBias,
    agreementPct: Math.max(0, Math.min(100, dominantPct)),
    bullishCount,
    bearishCount,
    neutralCount,
    bullishWeightPct,
    bearishWeightPct,
    neutralWeightPct,
    votes,
    conflicts: conflicts.slice(0, 4),
    elapsedMs,
  };
}
