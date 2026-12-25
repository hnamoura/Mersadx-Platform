import { isDrawingDuplicate, stripDuplicatePriceSuffix } from "@/lib/drawing-helpers";
import { normalizeSelectedSchools, type AIAnalysisPayload, type AISchool, type AIZone } from "@/lib/ai/types";
import type { Drawing } from "@/lib/stores/drawing-store";

const SR_ZONE_TYPES = new Set(["SR", "SR_FLIP", "LIQ"]);

function isValidPrice(p: unknown): p is number {
  return typeof p === "number" && Number.isFinite(p) && p > 0;
}

function isValidTs(t: unknown): t is number {
  return typeof t === "number" && Number.isFinite(t) && t > 0;
}

/**
 * Converts real AI-detected structures across ALL 15 canonical schools into
 * standard editable `Drawing` payloads (without `id`), strictly scoped to the
 * active/requested schools and deduplicated via `isDrawingDuplicate`.
 */
export function buildAutoDrawingsFromAI(
  payload: AIAnalysisPayload | null,
  zones: readonly AIZone[],
  existingDrawings: readonly Drawing[],
  symbol: string,
  allowedSchoolsOverride?: readonly AISchool[]
): Array<Omit<Drawing, "id">> {
  const cleanSymbol = symbol.trim();
  if (!cleanSymbol) return [];

  const activeSchools = new Set<AISchool>(
    normalizeSelectedSchools(
      allowedSchoolsOverride ?? payload?.selectedSchools ?? payload?.school
    )
  );
  const has = (s: AISchool) => activeSchools.has(s);

  const timeframe = payload?.timeframe;
  const accepted: Drawing[] = [...existingDrawings];
  const output: Array<Omit<Drawing, "id">> = [];

  const tryPush = (candidate: Omit<Drawing, "id">) => {
    const cleanLabel = candidate.label ? stripDuplicatePriceSuffix(candidate.label) : undefined;
    const normalized: Omit<Drawing, "id"> = {
      ...candidate,
      symbol: cleanSymbol,
      timeframe: candidate.timeframe ?? timeframe,
      label: cleanLabel,
      visible: true,
      source: "ai-promoted",
    };
    if (isDrawingDuplicate(accepted, normalized, cleanSymbol)) {
      return;
    }
    output.push(normalized);
    accepted.push({
      ...normalized,
      id: `auto-tmp-${output.length}`,
    });
  };

  const fallbackTs =
    zones.find((z) => isValidTs(z.time_start))?.time_start ??
    payload?.primaryHarmonic?.points?.find((p) => isValidTs(p.timestamp))?.timestamp ??
    payload?.primaryWave?.points?.find((p) => isValidTs(p.timestamp))?.timestamp ??
    payload?.structureBreaks?.find((b) => isValidTs(b.fromTime))?.fromTime ??
    payload?.chartPatterns?.find((p) => p.upperTrendline && isValidTs(p.upperTrendline[0].timestamp))
      ?.upperTrendline?.[0].timestamp ??
    payload?.volumeProfile?.timeStart ??
    payload?.gannCycles?.anchorTime ??
    Date.now();

  const zoneSchoolsActive =
    has("ict") || has("smc") || has("sr") || has("price_action") || has("wyckoff") || has("liquidity") || has("mtf");

  // 1. Zones (strictly gated to zone-producing schools)
  if (zoneSchoolsActive) {
    const zoneList = zones.length > 0 ? zones : payload?.zones ?? [];
    for (const z of zoneList) {
      if (!isValidPrice(z.price_high) || !isValidPrice(z.price_low)) continue;
      const tsStart = isValidTs(z.time_start) ? z.time_start : fallbackTs;
      const tsEnd = isValidTs(z.time_end) ? z.time_end : tsStart;
      if (SR_ZONE_TYPES.has(z.type)) {
        const levelPrice = (z.price_high + z.price_low) / 2;
        tryPush({
          tool: "horizontal-line",
          points: [{ timestamp: tsStart, value: levelPrice }],
          color: z.color || "#f59e0b",
          lineStyle: z.type === "LIQ" ? "dashed" : "solid",
          visible: true,
          label: z.label || `${z.type}`,
        });
      } else {
        tryPush({
          tool: "rectangle",
          points: [
            { timestamp: tsStart, value: Math.max(z.price_high, z.price_low) },
            { timestamp: tsEnd, value: Math.min(z.price_high, z.price_low) },
          ],
          color: z.color || "#7c3aed",
          visible: true,
          label: z.label || `${z.type}`,
        });
      }
    }
  }

  if (!payload) return output;

  // 2. Explicit AI key S/R levels (sr / mtf / regime)
  if ((has("sr") || has("mtf") || has("regime")) && Array.isArray(payload.keyLevels)) {
    for (const lvl of payload.keyLevels) {
      if (!isValidPrice(lvl)) continue;
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: fallbackTs, value: lvl }],
        color: "#06b6d4",
        lineStyle: "dashed",
        visible: true,
        label: "Key Level",
      });
    }
  }

  // 3. Structure breaks (BOS / CHoCH) -> trendlines (smc / ict / liquidity / price_action / mtf / regime)
  if (
    (has("smc") || has("ict") || has("liquidity") || has("price_action") || has("mtf") || has("regime")) &&
    Array.isArray(payload.structureBreaks)
  ) {
    for (const brk of payload.structureBreaks) {
      if (!isValidPrice(brk.price) || !isValidTs(brk.fromTime) || !isValidTs(brk.toTime)) continue;
      tryPush({
        tool: "trendline",
        points: [
          { timestamp: brk.fromTime, value: brk.price },
          { timestamp: brk.toTime, value: brk.price },
        ],
        color: brk.direction === "bullish" ? "#22c55e" : "#ef4444",
        lineStyle: brk.kind === "CHoCH" ? "dashed" : "solid",
        visible: true,
        label: brk.kind,
      });
    }
  }

  // 4. Classical chart pattern trendlines & necklines (patterns)
  if (has("patterns") && Array.isArray(payload.chartPatterns)) {
    for (const pat of payload.chartPatterns) {
      const color =
        pat.bias === "bullish" ? "#22c55e" : pat.bias === "bearish" ? "#ef4444" : "#f59e0b";
      const segments: Array<{
        seg: typeof pat.upperTrendline;
        suffix: string;
        style: "solid" | "dashed";
      }> = [
        { seg: pat.upperTrendline, suffix: "Upper", style: "solid" },
        { seg: pat.lowerTrendline, suffix: "Lower", style: "solid" },
        { seg: pat.necklineLine, suffix: "Neckline", style: "dashed" },
      ];
      for (const { seg, suffix, style } of segments) {
        if (!seg || seg.length < 2) continue;
        const [p1, p2] = seg;
        if (!isValidPrice(p1.price) || !isValidPrice(p2.price)) continue;
        if (!isValidTs(p1.timestamp) || !isValidTs(p2.timestamp)) continue;
        tryPush({
          tool: "trendline",
          points: [
            { timestamp: p1.timestamp, value: p1.price },
            { timestamp: p2.timestamp, value: p2.price },
          ],
          color,
          lineStyle: style,
          visible: true,
          label: `${pat.name} ${suffix}`,
        });
      }
      if (isValidPrice(pat.necklinePrice)) {
        const nkTs = isValidTs(pat.points?.[0]?.timestamp) ? pat.points![0].timestamp : fallbackTs;
        tryPush({
          tool: "horizontal-line",
          points: [{ timestamp: nkTs, value: pat.necklinePrice }],
          color,
          lineStyle: "dashed",
          visible: true,
          label: `${pat.name} Neckline`,
        });
      }
    }
  }

  // 5. Elliott Wave points & channel (elliott)
  if (has("elliott") && payload.primaryWave) {
    const pw = payload.primaryWave;
    const ch = pw.channel;
    if (
      ch &&
      isValidPrice(ch.baseStart.price) &&
      isValidPrice(ch.baseEnd.price) &&
      isValidPrice(ch.parallelStart.price) &&
      isValidTs(ch.baseStart.timestamp) &&
      isValidTs(ch.baseEnd.timestamp) &&
      isValidTs(ch.parallelStart.timestamp)
    ) {
      tryPush({
        tool: "parallel-channel",
        points: [
          { timestamp: ch.baseStart.timestamp, value: ch.baseStart.price },
          { timestamp: ch.baseEnd.timestamp, value: ch.baseEnd.price },
          { timestamp: ch.parallelStart.timestamp, value: ch.parallelStart.price },
        ],
        color: pw.direction === "bullish" ? "#8b5cf6" : "#f43f5e",
        lineStyle: "dashed",
        visible: true,
        label: ch.label || "Elliott Channel",
      });
    }
    const wavePts = (pw.points ?? []).filter(
      (p) => isValidPrice(p.price) && isValidTs(p.timestamp)
    );
    if (wavePts.length >= 2) {
      tryPush({
        tool: "elliott-wave",
        points: wavePts.slice(0, 6).map((p) => ({ timestamp: p.timestamp, value: p.price })),
        color: pw.direction === "bullish" ? "#8b5cf6" : "#f43f5e",
        lineStyle: "solid",
        visible: true,
        label: `Elliott ${pw.activeWave || pw.pattern}`,
      });
    }
    if (isValidPrice(pw.invalidationPrice)) {
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: wavePts[0]?.timestamp ?? fallbackTs, value: pw.invalidationPrice }],
        color: "#ef4444",
        lineStyle: "dashed",
        visible: true,
        label: "Elliott Invalidation",
      });
    }
  }

  // 6. Harmonic XABCD + PRZ rectangle + TP levels (harmonic)
  if (has("harmonic") && payload.primaryHarmonic) {
    const ph = payload.primaryHarmonic;
    const hPts = (ph.points ?? []).filter(
      (p) => isValidPrice(p.price) && isValidTs(p.timestamp)
    );
    const hColor = ph.direction === "bullish" ? "#22c55e" : "#ef4444";
    if (hPts.length >= 4) {
      tryPush({
        tool: hPts.length >= 5 ? "xabcd" : "abcd",
        points: hPts.slice(0, 5).map((p) => ({ timestamp: p.timestamp, value: p.price })),
        color: hColor,
        lineStyle: "solid",
        visible: true,
        label: `${ph.pattern} (${ph.direction})`,
      });
    }
    if (ph.prz && isValidPrice(ph.prz.low) && isValidPrice(ph.prz.high)) {
      const startTs = hPts[hPts.length - 1]?.timestamp ?? fallbackTs;
      tryPush({
        tool: "rectangle",
        points: [
          { timestamp: startTs, value: Math.max(ph.prz.low, ph.prz.high) },
          { timestamp: startTs + 3_600_000 * 6, value: Math.min(ph.prz.low, ph.prz.high) },
        ],
        color: "#a855f7",
        visible: true,
        label: ph.prz.label || `${ph.pattern} PRZ`,
      });
    }
    if (isValidPrice(ph.tp1)) {
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: hPts[hPts.length - 1]?.timestamp ?? fallbackTs, value: ph.tp1 }],
        color: "#22c55e",
        lineStyle: "dashed",
        visible: true,
        label: `${ph.pattern} TP1`,
      });
    }
    if (isValidPrice(ph.invalidationPrice)) {
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: hPts[hPts.length - 1]?.timestamp ?? fallbackTs, value: ph.invalidationPrice }],
        color: "#ef4444",
        lineStyle: "dashed",
        visible: true,
        label: `${ph.pattern} SL`,
      });
    }
  }

  // 7. Fibonacci levels -> horizontal lines (fibonacci / ict)
  if ((has("fibonacci") || has("ict")) && Array.isArray(payload.fibLevels)) {
    const keyRatios = new Set([0, 0.382, 0.5, 0.618, 0.786, 1]);
    for (const fib of payload.fibLevels) {
      if (!keyRatios.has(fib.ratio) || !isValidPrice(fib.price)) continue;
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: isValidTs(fib.fromTime) ? fib.fromTime : fallbackTs, value: fib.price }],
        color: fib.isGolden ? "#a855f7" : "#38bdf8",
        lineStyle: fib.isGolden ? "solid" : "dashed",
        visible: true,
        label: `Fib ${fib.label}`,
      });
    }
  }

  // 8. Liquidity equal highs / lows & equilibrium (liquidity)
  if (has("liquidity") && payload.liquidity) {
    for (const eq of payload.liquidity.equalLevels?.slice(0, 4) ?? []) {
      if (!isValidPrice(eq.price)) continue;
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: isValidTs(eq.timeStart) ? eq.timeStart : fallbackTs, value: eq.price }],
        color: "#f59e0b",
        lineStyle: "dashed",
        visible: true,
        label: eq.kind,
      });
    }
    const eq50 = payload.liquidity.equilibrium?.eq50;
    if (isValidPrice(eq50)) {
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: payload.liquidity.equilibrium.timeStart || fallbackTs, value: eq50 }],
        color: "#38bdf8",
        lineStyle: "dotted",
        visible: true,
        label: "EQ 50%",
      });
    }
  }

  // 9. Volume profile POC / VAH / VAL (volume_profile)
  if (has("volume_profile") && payload.volumeProfile) {
    const vp = payload.volumeProfile;
    const vpTs = isValidTs(vp.timeStart) ? vp.timeStart : fallbackTs;
    const levels: Array<{ price: number; label: string; color: string; style: "solid" | "dashed" }> = [
      { price: vp.poc, label: "POC", color: "#ec4899", style: "solid" },
      { price: vp.vah, label: "VAH", color: "#3b82f6", style: "dashed" },
      { price: vp.val, label: "VAL", color: "#3b82f6", style: "dashed" },
    ];
    for (const lv of levels) {
      if (!isValidPrice(lv.price)) continue;
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: vpTs, value: lv.price }],
        color: lv.color,
        lineStyle: lv.style,
        visible: true,
        label: lv.label,
      });
    }
  }

  // 10. Wyckoff range & Creek/Ice (wyckoff)
  if (has("wyckoff") && payload.wyckoff) {
    const wy = payload.wyckoff;
    const wyTs = isValidTs(wy.timeStart) ? wy.timeStart : fallbackTs;
    if (isValidPrice(wy.creekOrIce)) {
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: wyTs, value: wy.creekOrIce }],
        color: "#f59e0b",
        lineStyle: "dashed",
        visible: true,
        label: wy.direction === "bullish" ? "Creek" : "Ice",
      });
    }
    if (isValidPrice(wy.rangeLow) && isValidPrice(wy.rangeHigh)) {
      tryPush({
        tool: "rectangle",
        points: [
          { timestamp: wyTs, value: Math.max(wy.rangeHigh, wy.rangeLow) },
          { timestamp: isValidTs(wy.timeEnd) ? wy.timeEnd : wyTs + 3_600_000 * 10, value: Math.min(wy.rangeHigh, wy.rangeLow) },
        ],
        color: wy.direction === "bullish" ? "#10b981" : "#f43f5e",
        visible: true,
        label: `Wyckoff ${wy.schematic} (${wy.phase})`,
      });
    }
  }

  // 11. Price Action Quasimodo (price_action)
  if (has("price_action") && payload.priceAction?.quasimodo) {
    const qml = payload.priceAction.quasimodo;
    if (isValidPrice(qml.qmlPrice)) {
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: isValidTs(qml.qmlTime) ? qml.qmlTime : fallbackTs, value: qml.qmlPrice }],
        color: qml.direction === "bullish" ? "#22c55e" : "#ef4444",
        lineStyle: "dashed",
        visible: true,
        label: `QML (${qml.direction})`,
      });
    }
  }

  // 12. Divergences -> trendlines (divergence)
  if (has("divergence") && Array.isArray(payload.divergences)) {
    for (const div of payload.divergences.slice(0, 3)) {
      if (
        !isValidPrice(div.p1.price) ||
        !isValidPrice(div.p2.price) ||
        !isValidTs(div.p1.timestamp) ||
        !isValidTs(div.p2.timestamp)
      ) {
        continue;
      }
      tryPush({
        tool: "trendline",
        points: [
          { timestamp: div.p1.timestamp, value: div.p1.price },
          { timestamp: div.p2.timestamp, value: div.p2.price },
        ],
        color: div.direction === "bullish" ? "#22c55e" : "#ef4444",
        lineStyle: div.kind === "hidden" ? "dashed" : "solid",
        visible: true,
        label: `${div.kind === "hidden" ? "HID" : "REG"} ${div.indicator} Div`,
      });
    }
  }

  // 13. Gann & Time Cycles Square of 9 + Fib Time Zones (gann_cycles)
  if (has("gann_cycles") && payload.gannCycles) {
    const gc = payload.gannCycles;
    const gcTs = isValidTs(gc.anchorTime) ? gc.anchorTime : fallbackTs;
    for (const sq of gc.squareOf9Levels?.slice(0, 4) ?? []) {
      if (!isValidPrice(sq.price)) continue;
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: gcTs, value: sq.price }],
        color: sq.kind === "support" ? "#22c55e" : "#ef4444",
        lineStyle: "dotted",
        visible: true,
        label: `Gann ${sq.label}`,
      });
    }
    if (isValidTs(gc.nextCycleTurnTime) && isValidPrice(gc.anchorPrice)) {
      tryPush({
        tool: "vertical-line",
        points: [{ timestamp: gc.nextCycleTurnTime, value: gc.anchorPrice }],
        color: "#a855f7",
        lineStyle: "dashed",
        visible: true,
        label: `Cycle Turn (${gc.dominantCycleBars}b)`,
      });
    }
  }

  // 14. MTF nearest key levels (mtf)
  if (has("mtf") && Array.isArray(payload.mtfSignals)) {
    for (const m of payload.mtfSignals) {
      if (!isValidPrice(m.nearestLevelPrice)) continue;
      tryPush({
        tool: "horizontal-line",
        points: [{ timestamp: fallbackTs, value: m.nearestLevelPrice }],
        color: m.bias === "bullish" ? "#22c55e" : m.bias === "bearish" ? "#ef4444" : "#94a3b8",
        lineStyle: "dotted",
        visible: true,
        label: `MTF ${m.timeframe} (${m.bias})`,
      });
    }
  }

  // 15. Market Regime invalidation / trend anchor (regime)
  if (has("regime") && payload.regime && isValidPrice(payload.invalidationPrice)) {
    tryPush({
      tool: "horizontal-line",
      points: [{ timestamp: fallbackTs, value: payload.invalidationPrice }],
      color: "#f59e0b",
      lineStyle: "dashed",
      visible: true,
      label: `Regime ${payload.regime.regime}`,
    });
  }

  return output;
}
