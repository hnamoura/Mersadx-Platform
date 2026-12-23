import { isDrawingDuplicate, stripDuplicatePriceSuffix } from "@/lib/drawing-helpers";
import type { AIAnalysisPayload, AIZone } from "@/lib/ai/types";
import type { Drawing } from "@/lib/stores/drawing-store";

const SR_ZONE_TYPES = new Set(["SR", "SR_FLIP", "LIQ"]);

function isValidPrice(p: unknown): p is number {
  return typeof p === "number" && Number.isFinite(p) && p > 0;
}

function isValidTs(t: unknown): t is number {
  return typeof t === "number" && Number.isFinite(t) && t > 0;
}

/**
 * Converts real AI-detected S/R levels, zones, structure breaks, trendlines, and channels
 * into standard editable `Drawing` payloads (without `id`), strictly deduplicated via
 * `isDrawingDuplicate` against both `existingDrawings` and earlier items in the same batch.
 */
export function buildAutoDrawingsFromAI(
  payload: AIAnalysisPayload | null,
  zones: readonly AIZone[],
  existingDrawings: readonly Drawing[],
  symbol: string
): Array<Omit<Drawing, "id">> {
  const cleanSymbol = symbol.trim();
  if (!cleanSymbol) return [];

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

  // Determine a sensible fallback timestamp from real payload data
  const fallbackTs =
    zones.find((z) => isValidTs(z.time_start))?.time_start ??
    payload?.structureBreaks?.find((b) => isValidTs(b.fromTime))?.fromTime ??
    payload?.chartPatterns?.find((p) => p.upperTrendline && isValidTs(p.upperTrendline[0].timestamp))
      ?.upperTrendline?.[0].timestamp ??
    payload?.volumeProfile?.timeStart ??
    Date.now();

  // 1. Zones: S/R levels -> editable horizontal-line; Supply/Demand/OB/FVG/OTE -> editable rectangle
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

  if (!payload) return output;

  // 2. Explicit AI key S/R levels
  if (Array.isArray(payload.keyLevels)) {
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

  // 3. Structure breaks (BOS / CHoCH) -> trendlines
  if (Array.isArray(payload.structureBreaks)) {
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

  // 4. Classical chart pattern trendlines & necklines
  if (Array.isArray(payload.chartPatterns)) {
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
    }
  }

  // 5. Elliott Wave channel -> parallel-channel
  const ch = payload.primaryWave?.channel;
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
      color: payload.primaryWave?.direction === "bullish" ? "#8b5cf6" : "#f43f5e",
      lineStyle: "dashed",
      visible: true,
      label: ch.label || "AI Channel",
    });
  }

  // 6. Liquidity equal highs / lows -> horizontal-line
  if (payload.liquidity?.equalLevels?.length) {
    for (const eq of payload.liquidity.equalLevels.slice(0, 4)) {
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
  }

  // 7. Volume profile POC / VAH / VAL -> horizontal-line
  const vp = payload.volumeProfile;
  if (vp) {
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

  // 8. Wyckoff Creek/Ice -> horizontal-line
  if (payload.wyckoff && isValidPrice(payload.wyckoff.creekOrIce)) {
    tryPush({
      tool: "horizontal-line",
      points: [
        {
          timestamp: isValidTs(payload.wyckoff.timeStart) ? payload.wyckoff.timeStart : fallbackTs,
          value: payload.wyckoff.creekOrIce,
        },
      ],
      color: "#f59e0b",
      lineStyle: "dashed",
      visible: true,
      label: payload.wyckoff.direction === "bullish" ? "Creek" : "Ice",
    });
  }

  // 9. Divergences -> trendlines
  if (Array.isArray(payload.divergences)) {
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

  return output;
}
