import { formatAIPricePlain, solvePixelYCollisions } from "@/lib/ai/format";
import {
  buildXAxisDateBadge,
  buildYAxisPriceBadge,
  computeFibLevelPrices,
  computePositionSizing,
  computeTrendlineStats,
  formatDrawingPrice,
  getContrastTextColor,
  isChartLogScale,
  isYAxisBadgeEnabled,
} from "@/lib/drawing-pro";
import { computeVolumeProfileBins } from "@/lib/chart-indicators";
import { labelAlreadyContainsPrice, stripDuplicatePriceSuffix } from "@/lib/drawing-helpers";

export function registerCustomDrawingOverlays(kc: typeof import("klinecharts")): void {
  // ── 2. Custom Overlays ───────────────────────────────────────────────────
  kc.registerOverlay({
    name: "aiZone",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ext = (overlay.extendData || {}) as {
        label?: string;
        type?: string;
        color?: string;
        status?: string;
        confidence?: number;
        selected?: boolean;
        theme?: "dark" | "light";
        labelOffsetY?: number;
      };
      const color = ext.color || "#7c3aed";
      const isMitigated = ext.status === "mitigated";
      const isSelected = Boolean(ext.selected);
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const width = Math.max(24, Math.abs(p2.x - p1.x));
      const height = Math.max(8, Math.abs(p2.y - p1.y));
      const confTag = typeof ext.confidence === "number" ? ` · ${ext.confidence}%` : "";
      const alphaHex = isSelected ? "26" : isMitigated ? "0a" : "16";
      const tagText = isSelected
        ? `${ext.type ? `[${ext.type}] ` : ""}${ext.label || "Zone"}${confTag}`
        : `${ext.type || "ZONE"}`;

      return [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: {
            style: "stroke_fill",
            color: `${color}${alphaHex}`,
            borderColor: `${color}${isMitigated ? "66" : "bb"}`,
            borderSize: isSelected ? 1.8 : 1,
            borderStyle: isMitigated ? "dashed" : "solid",
          },
        },
        {
          type: "rect",
          ignoreEvent: true,
          attrs: { x: x + width - (isSelected ? 4 : 3), y, width: isSelected ? 4 : 3, height },
          styles: {
            style: "fill",
            color: `${color}${isMitigated ? "88" : "dd"}`,
          },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: Math.max(x + 6, x + width - 8),
            y: y + 6 + (ext.labelOffsetY ?? 0),
            text: tagText,
            align: "right",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: isSelected ? 12 : 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: `${color}${isSelected ? "f2" : isMitigated ? "88" : "cc"}`,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "aiElliottWave",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const dataList = chart.getDataList?.() ?? [];
      if (!dataList.length) return [];
      const ext = (overlay.extendData || {}) as {
        points?: Array<{ label: string; price: number; timestamp: number; kind: "high" | "low"; fibRatioLabel?: string }>;
        projectedPoints?: Array<{ label: string; price: number; timestamp: number; kind: "high" | "low"; fibRatioLabel?: string }>;
        subWaves?: Array<{ label: string; price: number; timestamp: number; kind: "high" | "low" }>;
        channel?: {
          baseStart: { timestamp: number; price: number };
          baseEnd: { timestamp: number; price: number };
          parallelStart: { timestamp: number; price: number };
          parallelEnd: { timestamp: number; price: number };
        } | null;
        direction?: "bullish" | "bearish";
        degree?: string;
        isAlternate?: boolean;
        selected?: boolean;
        theme?: "dark" | "light";
      };
      const isLight = ext.theme === "light";
      const pts = ext.points ?? [];
      if (pts.length < 2) return [];

      const n = dataList.length;
      const xLast = xAxis.convertToPixel(n - 1);
      const xPrev = xAxis.convertToPixel(Math.max(0, n - 2));
      const barPx = Math.max(4, Math.abs(xLast - xPrev));
      const stepMs = n > 1 ? Math.max(60_000, dataList[n - 1].timestamp - dataList[Math.max(0, n - 2)].timestamp) : 3_600_000;
      const lastTs = dataList[n - 1].timestamp;

      const toPixelPt = (p: { timestamp: number; price: number }) => {
        let idx = -1;
        if (p.timestamp <= lastTs) {
          for (let i = 0; i < n; i++) {
            if (dataList[i].timestamp >= p.timestamp) {
              idx = i;
              break;
            }
          }
          if (idx < 0) idx = 0;
          return { x: xAxis.convertToPixel(idx), y: yAxis.convertToPixel(p.price) };
        }
        const barsAhead = (p.timestamp - lastTs) / stepMs;
        return { x: xLast + barsAhead * barPx, y: yAxis.convertToPixel(p.price) };
      };

      const baseColor = ext.isAlternate
        ? (isLight ? "#d97706" : "#f59e0b")
        : ext.direction === "bearish"
          ? (isLight ? "#e11d48" : "#f43f5e")
          : (isLight ? "#6d28d9" : "#8b5cf6");
      const lineSize = ext.selected ? 2.8 : ext.isAlternate ? 1.6 : 2.2;
      const waveCoords = pts.map(toPixelPt);
      const figures: any[] = [];

      // Multi-degree Elliott parallel trend channel (0-2/1 or 2-4/3)
      if (ext.channel && !ext.isAlternate) {
        const chB0 = toPixelPt(ext.channel.baseStart);
        const chB1 = toPixelPt(ext.channel.baseEnd);
        const chP0 = toPixelPt(ext.channel.parallelStart);
        const chP1 = toPixelPt(ext.channel.parallelEnd);
        figures.push({
          type: "polygon",
          ignoreEvent: true,
          attrs: { coordinates: [chB0, chB1, chP1, chP0] },
          styles: { style: "fill", color: `${baseColor}12` },
        });
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [chB0, chB1] },
            styles: { color: `${baseColor}88`, size: 1.1, style: "dashed", dashedValue: [4, 4] },
          },
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [chP0, chP1] },
            styles: { color: `${baseColor}88`, size: 1.1, style: "dashed", dashedValue: [4, 4] },
          }
        );
      }

      figures.push({
        type: "line",
        attrs: { coordinates: waveCoords },
        styles: {
          color: baseColor,
          size: lineSize,
          style: ext.isAlternate ? "dashed" : "solid",
          dashedValue: [5, 4],
        },
      });

      // Sub-wave multi-degree tags ((i)-(v) / (a)-(c))
      if (!ext.isAlternate && Array.isArray(ext.subWaves)) {
        ext.subWaves.slice(0, 14).forEach((sw) => {
          const sc = toPixelPt(sw);
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: sc.x,
              y: sw.kind === "high" ? sc.y - 10 : sc.y + 8,
              text: sw.label,
              align: "center",
            },
            styles: {
              style: "fill",
              color: isLight ? "#475569" : "#cbd5e1",
              size: 10,
              weight: "600",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: "transparent",
            },
          });
        });
      }

      // Projected dashed continuation leg(s)
      const proj = ext.projectedPoints ?? [];
      if (proj.length > 0 && waveCoords.length > 0) {
        const projCoords = [waveCoords[waveCoords.length - 1], ...proj.map(toPixelPt)];
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: projCoords },
          styles: {
            color: baseColor,
            size: 1.6,
            style: "dashed",
            dashedValue: [4, 4],
          },
        });
        proj.forEach((pp, pIdx) => {
          const pc = projCoords[pIdx + 1];
          const isHigh = pp.kind === "high";
          figures.push({
            type: "circle",
            ignoreEvent: true,
            attrs: { x: pc.x, y: pc.y, r: 4 },
            styles: { style: "stroke", color: baseColor, borderSize: 1.6 },
          });
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: pc.x,
              y: isHigh ? pc.y - 19 : pc.y + 10,
              text: ext.selected && pp.fibRatioLabel ? `${pp.label} ${pp.fibRatioLabel}` : pp.label,
              align: "center",
            },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 11,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: `${baseColor}dd`,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 4,
            },
          });
        });
      }

      // Confirmed wave vertex tags + midpoint Fib ratio pills
      pts.forEach((pt, idx) => {
        const c = waveCoords[idx];
        const isHigh = pt.kind === "high";
        const tag = ext.degree === "Primary" ? `((${pt.label}))` : ext.degree === "Minor" ? pt.label : `(${pt.label})`;
        figures.push({
          type: "circle",
          attrs: { x: c.x, y: c.y, r: 4.5 },
          styles: { style: "fill", color: baseColor },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: c.x,
            y: isHigh ? c.y - 20 : c.y + 10,
            text: tag,
            align: "center",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 12,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: baseColor,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
        if (ext.selected && pt.fibRatioLabel && idx > 0) {
          const prevC = waveCoords[idx - 1];
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: (prevC.x + c.x) / 2,
              y: (prevC.y + c.y) / 2 - 10,
              text: pt.fibRatioLabel,
              align: "center",
            },
            styles: {
              style: "fill",
              color: isLight ? "#0f172a" : "#eef2f7",
              size: 11,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: isLight ? "rgba(241, 245, 249, 0.94)" : "rgba(10, 13, 22, 0.88)",
              borderColor: baseColor,
              borderSize: 1,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          });
        }
      });

      return figures.length > 0 ? figures : (coordinates.length ? [] : []);
    },
  });

  kc.registerOverlay({
    name: "aiHarmonicPattern",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis, bounding }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const dataList = chart.getDataList?.() ?? [];
      if (!dataList.length) return [];
      const ext = (overlay.extendData || {}) as {
        pattern?: string;
        direction?: "bullish" | "bearish";
        status?: "completed" | "forming";
        accuracyScore?: number;
        points?: Array<{ label: string; price: number; timestamp: number; kind: "high" | "low"; projected?: boolean }>;
        ratios?: Array<{ leg: string; actual: number; passed: boolean }>;
        prz?: { low: number; high: number; center: number };
        invalidationPrice?: number;
        tp1?: number;
        tp2?: number;
        formingDTarget?: { low: number; high: number; projectedPrice: number; projectedTime: number } | null;
        isAlternate?: boolean;
        selected?: boolean;
        showInvalidation?: boolean;
        hideInvalidationLabel?: boolean;
        symbol?: string;
        theme?: "dark" | "light";
      };
      const pts = ext.points ?? [];
      if (pts.length < 4) return [];

      const isLight = ext.theme === "light";
      const isBull = ext.direction !== "bearish";
      const isForming = ext.status === "forming";
      const isAlt = Boolean(ext.isAlternate);

      const n = dataList.length;
      const xLast = xAxis.convertToPixel(n - 1);
      const xPrev = xAxis.convertToPixel(Math.max(0, n - 2));
      const barPx = Math.max(4, Math.abs(xLast - xPrev));
      const stepMs = n > 1 ? Math.max(60_000, dataList[n - 1].timestamp - dataList[Math.max(0, n - 2)].timestamp) : 3_600_000;
      const lastTs = dataList[n - 1].timestamp;

      const toPixelPt = (p: { timestamp: number; price: number }) => {
        if (p.timestamp <= lastTs) {
          let idx = 0;
          for (let i = 0; i < n; i++) {
            if (dataList[i].timestamp >= p.timestamp) {
              idx = i;
              break;
            }
          }
          return { x: xAxis.convertToPixel(idx), y: yAxis.convertToPixel(p.price) };
        }
        const barsAhead = (p.timestamp - lastTs) / stepMs;
        return { x: xLast + barsAhead * barPx, y: yAxis.convertToPixel(p.price) };
      };

      const baseColor = isAlt
        ? (isLight ? "#d97706" : "#f59e0b")
        : isBull
          ? (isLight ? "#059669" : "#10b981")
          : (isLight ? "#e11d48" : "#f43f5e");
      const fillAlpha = isAlt ? "14" : ext.selected ? "30" : "22";
      const coords = pts.map(toPixelPt);
      const figures: any[] = [];

      // 1. Shaded triangles (X-A-B & B-C-D for 5pt; A-B-C & B-C-D for 4pt; 0-1-A, A-2-B, 2-B-3 for 6pt)
      if (coords.length === 5) {
        figures.push(
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[0], coords[1], coords[2]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } },
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[2], coords[3], coords[4]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } }
        );
      } else if (coords.length === 4) {
        figures.push(
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[0], coords[1], coords[2]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } },
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[1], coords[2], coords[3]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } }
        );
      } else if (coords.length >= 6) {
        figures.push(
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[0], coords[1], coords[2]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } },
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[2], coords[3], coords[4]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } },
          { type: "polygon", ignoreEvent: true, attrs: { coordinates: [coords[3], coords[4], coords[5]] }, styles: { style: "fill", color: `${baseColor}${fillAlpha}` } }
        );
      }

      // 2. Internal structural dashed diagonals (X-B, A-C, B-D / X-D)
      const internalPairs: Array<[number, number]> =
        coords.length >= 5
          ? [[0, 2], [1, 3], [2, 4], [0, 4]]
          : [[0, 2], [1, 3]];
      for (const [iA, iB] of internalPairs) {
        if (coords[iA] && coords[iB]) {
          figures.push({
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [coords[iA], coords[iB]] },
            styles: { color: `${baseColor}77`, size: 1, style: "dashed", dashedValue: [4, 4] },
          });
        }
      }

      // 3. Main pattern legs (solid confirmed legs, dashed forming final leg)
      const lastPtProjected = Boolean(pts[pts.length - 1]?.projected);
      const confirmedCoords = lastPtProjected ? coords.slice(0, -1) : coords;
      if (confirmedCoords.length >= 2) {
        figures.push({
          type: "line",
          attrs: { coordinates: confirmedCoords },
          styles: {
            color: baseColor,
            size: ext.selected ? 2.6 : isAlt ? 1.6 : 2.1,
            style: isAlt ? "dashed" : "solid",
            dashedValue: [5, 4],
          },
        });
      }
      if (lastPtProjected && coords.length >= 2) {
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [coords[coords.length - 2], coords[coords.length - 1]] },
          styles: { color: baseColor, size: 1.8, style: "dashed", dashedValue: [5, 4] },
        });
      }

      // 4. Leg Fibonacci ratio labels
      const getLegEndpoints = (leg: string): [number, number] | null => {
        if (coords.length === 5) {
          if (leg === "AB/XA") return [1, 2];
          if (leg === "BC/AB") return [2, 3];
          if (leg === "CD/BC" || leg === "CD/XC") return [3, 4];
          if (leg === "AD/XA") return [0, 4];
          if (leg === "XC/XA") return [0, 3];
        } else if (coords.length === 4) {
          if (leg === "BC/AB") return [1, 2];
          if (leg === "CD/BC") return [2, 3];
          if (leg === "CD/AB") return [0, 3];
        } else if (coords.length >= 6) {
          if (leg === "R1") return [1, 2];
          if (leg === "D2") return [2, 3];
          if (leg === "R2") return [3, 4];
          if (leg === "D3") return [4, 5];
        }
        return null;
      };

      if (!isAlt && ext.ratios?.length) {
        ext.ratios.forEach((r) => {
          const pair = getLegEndpoints(r.leg);
          if (!pair) return;
          const pA = coords[pair[0]];
          const pB = coords[pair[1]];
          if (!pA || !pB) return;
          const clampedRatioY = Math.max(58, Math.min(bounding.height - 60, (pA.y + pB.y) / 2 - 8));
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: (pA.x + pB.x) / 2,
              y: clampedRatioY,
              text: `${r.leg} ${r.actual.toFixed(3)}`,
              align: "center",
              baseline: "middle",
            },
            styles: {
              style: "fill",
              color: isLight ? "#0f172a" : "#eef2f7",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: isLight ? "rgba(248, 250, 252, 0.92)" : "rgba(10, 13, 22, 0.88)",
              borderColor: baseColor,
              borderSize: 1,
              paddingLeft: 4,
              paddingRight: 4,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          });
        });
      }

      // 5. Vertex dots & X-A-B-C-D badges
      pts.forEach((pt, idx) => {
        const c = coords[idx];
        const isHigh = pt.kind === "high";
        const isProj = Boolean(pt.projected);
        figures.push({
          type: "circle",
          attrs: { x: c.x, y: c.y, r: isProj ? 5 : 4.2 },
          styles: { style: isProj ? "stroke" : "fill", color: baseColor, borderSize: 1.8 },
        });
        const badgeText =
          idx === pts.length - 1 && ext.pattern
            ? `${pt.label}${isProj ? "*" : ""} · ${ext.pattern} ${ext.accuracyScore ?? ""}%`
            : pt.label;
        const clampedBadgeY = Math.max(58, Math.min(bounding.height - 60, isHigh ? c.y - 18 : c.y + 12));
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: c.x,
            y: clampedBadgeY,
            text: badgeText.trim(),
            align: "center",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: isProj ? (isLight ? "#d97706" : "#f59e0b") : baseColor,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      });

      // 6. PRZ cluster box / Forming D-zone target + TP1 / TP2 + Invalidation line
      if (!isAlt && ext.prz) {
        const dCoord = coords[coords.length - 1];
        const cCoord = coords[coords.length - 2];
        const boxStartX = isForming ? Math.min(dCoord.x - barPx * 3, cCoord.x + barPx * 2) : dCoord.x - barPx * 2;
        const boxEndX = Math.max(dCoord.x + barPx * 10, boxStartX + 110);
        const yPrzHigh = yAxis.convertToPixel(ext.prz.high);
        const yPrzLow = yAxis.convertToPixel(ext.prz.low);
        const przColor = isForming ? "#f59e0b" : baseColor;

        figures.push(
          {
            type: "rect",
            ignoreEvent: true,
            attrs: {
              x: boxStartX,
              y: Math.min(yPrzHigh, yPrzLow),
              width: Math.max(40, boxEndX - boxStartX),
              height: Math.max(8, Math.abs(yPrzLow - yPrzHigh)),
            },
            styles: {
              style: "stroke_fill",
              color: `${przColor}24`,
              borderColor: przColor,
              borderSize: 1.2,
              borderStyle: isForming ? "dashed" : "solid",
              borderDashedValue: [4, 3],
            },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: {
              x: boxEndX - 4,
              y: Math.min(yPrzHigh, yPrzLow) - 10,
              text: isForming
                ? `D-TARGET ${formatAIPricePlain(ext.prz.low, ext.symbol)}–${formatAIPricePlain(ext.prz.high, ext.symbol)}`
                : `PRZ ${formatAIPricePlain(ext.prz.low, ext.symbol)}–${formatAIPricePlain(ext.prz.high, ext.symbol)}`,
              align: "right",
            },
            styles: {
              style: "fill",
              color: isForming ? "#0f172a" : "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: przColor,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 4,
            },
          }
        );

        const targetStartX = dCoord.x;
        const targetEndX = Math.max(boxEndX + 24, dCoord.x + 125);
        const drawTarget = (price: number | undefined, label: string, color: string, bg: string) => {
          if (!price || !Number.isFinite(price) || price <= 0) return;
          const yT = yAxis.convertToPixel(price);
          figures.push(
            {
              type: "line",
              ignoreEvent: true,
              attrs: { coordinates: [{ x: targetStartX, y: yT }, { x: targetEndX, y: yT }] },
              styles: { color, size: 1.2, style: "dashed", dashedValue: [4, 3] },
            },
            {
              type: "text",
              ignoreEvent: true,
              attrs: { x: targetEndX - 4, y: yT, text: `${label} ${formatAIPricePlain(price, ext.symbol)}`, align: "right", baseline: "middle" },
              styles: {
                style: "fill",
                color: "#ffffff",
                size: 10,
                weight: "bold",
                family: '"IBM Plex Mono", ui-monospace, monospace',
                backgroundColor: bg,
                paddingLeft: 5,
                paddingRight: 5,
                paddingTop: 1,
                paddingBottom: 1,
                borderRadius: 3,
              },
            }
          );
        };

        drawTarget(ext.tp1, "TP1 0.382 AD", "rgba(34, 197, 94, 0.85)", isLight ? "rgba(21, 128, 61, 0.92)" : "rgba(22, 163, 74, 0.9)");
        drawTarget(ext.tp2, "TP2 0.618 AD", "rgba(16, 185, 129, 0.9)", isLight ? "rgba(4, 120, 87, 0.94)" : "rgba(5, 150, 105, 0.92)");

        if (ext.showInvalidation !== false && !ext.hideInvalidationLabel && ext.invalidationPrice && ext.invalidationPrice > 0) {
          drawTarget(ext.invalidationPrice, "INV", "rgba(239, 68, 68, 0.85)", isLight ? "rgba(185, 28, 28, 0.94)" : "rgba(220, 38, 38, 0.92)");
        }
      }

      return figures.length > 0 ? figures : (coordinates.length ? [] : []);
    },
  });

  kc.registerOverlay({
    name: "aiInvalidationLine",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const y = coordinates[0].y;
      const val = Number(overlay.points?.[0]?.value ?? 0);
      const ext = (overlay.extendData || {}) as { labelOffsetY?: number; symbol?: string; theme?: "dark" | "light" };
      const labelY = Math.max(58, Math.min(bounding.height - 60, y - 10 + (ext.labelOffsetY ?? 0)));
      const isLight = ext.theme === "light";
      return [
        {
          type: "line",
          attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { style: "dashed", color: isLight ? "rgba(185, 28, 28, 0.78)" : "rgba(239, 68, 68, 0.78)", size: 1.3, dashedValue: [6, 4] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: Math.max(8, bounding.width - 10),
            y: labelY,
            text: `INV ${formatAIPricePlain(val, ext.symbol)}`,
            align: "right",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: isLight ? "rgba(185, 28, 28, 0.94)" : "rgba(220, 38, 38, 0.92)",
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "aiStructureBreak",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ext = (overlay.extendData || {}) as {
        kind?: "BOS" | "CHoCH";
        direction?: "bullish" | "bearish";
        swingTag?: string;
        hideSwingTag?: boolean;
        theme?: "dark" | "light";
      };
      const isLight = ext.theme === "light";
      const bull = ext.direction !== "bearish";
      const color = bull ? (isLight ? "#15803d" : "#22c55e") : (isLight ? "#b91c1c" : "#ef4444");
      const midX = (p1.x + p2.x) / 2;
      const figures: any[] = [
        {
          type: "line",
          attrs: { coordinates: [{ x: p1.x, y: p1.y }, { x: p2.x, y: p1.y }] },
          styles: { color, size: 1.4, style: "dashed", dashedValue: [4, 3] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: midX,
            y: bull ? p1.y - 13 : p1.y + 5,
            text: ext.kind || "BOS",
            align: "center",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
      ];
      if (ext.swingTag && !ext.hideSwingTag) {
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: p1.x,
            y: bull ? p1.y + 8 : p1.y - 16,
            text: ext.swingTag,
            align: "center",
          },
          styles: {
            style: "fill",
            color,
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: isLight ? "rgba(255, 255, 255, 0.92)" : "rgba(10, 13, 22, 0.88)",
            borderColor: color,
            borderSize: 1,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "aiFibLevels",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis, bounding }) => {
      if (!chart || !xAxis || !yAxis || coordinates.length < 2) return [];
      const ext = (overlay.extendData || {}) as {
        levels?: Array<{ ratio: number; label: string; price: number; isGolden?: boolean }>;
        symbol?: string;
        theme?: "dark" | "light";
      };
      const isLight = ext.theme === "light";
      const levels = ext.levels ?? [];
      if (!levels.length) return [];
      const x1 = Math.min(coordinates[0].x, coordinates[1].x);
      const x2 = Math.max(coordinates[0].x, coordinates[1].x, x1 + 96);
      const figures: any[] = [];
      const l618 = levels.find((l) => l.ratio === 0.618);
      const l786 = levels.find((l) => l.ratio === 0.786);
      if (l618 && l786) {
        const yA = yAxis.convertToPixel(l618.price);
        const yB = yAxis.convertToPixel(l786.price);
        figures.push({
          type: "rect",
          ignoreEvent: true,
          attrs: {
            x: x1,
            y: Math.min(yA, yB),
            width: x2 - x1,
            height: Math.max(4, Math.abs(yB - yA)),
          },
          styles: {
            style: "fill",
            color: "rgba(168, 85, 247, 0.08)",
          },
        });
      }

      const yRawItems = levels.map((lv, idx) => ({
        id: `fib-${idx}`,
        y: yAxis.convertToPixel(lv.price),
      }));
      const yOffsets = solvePixelYCollisions(yRawItems, 18);

      levels.forEach((lv, idx) => {
        const y = yRawItems[idx].y;
        const offsetY = yOffsets[`fib-${idx}`] ?? 0;
        const color = lv.isGolden
          ? (isLight ? "#7e22ce" : "#d8b4fe")
          : (isLight ? "#334155" : "#cbd5e1");
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y }, { x: x2, y }] },
          styles: {
            color: lv.isGolden ? "rgba(168, 85, 247, 0.78)" : "rgba(148,163,184,0.42)",
            size: lv.isGolden ? 1.3 : 1,
            style: "dashed",
            dashedValue: [4, 4],
          },
        });
        const clampedFibY = Math.max(58, Math.min(bounding.height - 60, y + offsetY - 9));
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: x2 - 6,
            y: clampedFibY,
            text: `${lv.label} · ${formatAIPricePlain(lv.price, ext.symbol)}`,
            align: "right",
          },
          styles: {
            style: "fill",
            color,
            size: 11,
            weight: lv.isGolden ? "bold" : "normal",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: isLight ? "rgba(248, 250, 252, 0.92)" : "rgba(10, 13, 22, 0.88)",
            borderColor: lv.isGolden ? "rgba(167, 139, 250, 0.42)" : "rgba(255, 255, 255, 0.12)",
            borderSize: 1,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      });
      return figures;
    },
  });

  kc.registerOverlay({
    name: "aiTradeSetup",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay, yAxis }) => {
      if (coordinates.length < 2 || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        direction: "long" | "short";
        entry: number;
        stopLoss: number;
        tp1: number;
        tp2: number;
        riskReward: number;
        symbol?: string;
        theme?: "dark" | "light";
        labelOffsets?: { entry?: number; sl?: number; tp1?: number; tp2?: number };
      };
      const isLight = ext.theme === "light";
      const x1 = Math.min(coordinates[0].x, coordinates[1].x);
      const x2 = Math.min(x1 + 170, Math.max(coordinates[0].x, coordinates[1].x, x1 + 104));
      const w = x2 - x1;
      const yE = yAxis.convertToPixel(ext.entry);
      const ySL = yAxis.convertToPixel(ext.stopLoss);
      const yTP1 = yAxis.convertToPixel(ext.tp1);
      const yTP2 = yAxis.convertToPixel(ext.tp2);
      const fmtP = (p: number) => formatAIPricePlain(p, ext.symbol);
      const offs = ext.labelOffsets || {};

      return [
        // Reward area (Entry -> TP2)
        {
          type: "rect",
          attrs: { x: x1, y: Math.min(yE, yTP2), width: w, height: Math.max(6, Math.abs(yTP2 - yE)) },
          styles: { style: "stroke_fill", color: "rgba(34, 197, 94, 0.08)", borderColor: "rgba(34, 197, 94, 0.58)", borderSize: 1, borderStyle: "dashed", borderDashedValue: [4, 3] },
        },
        // Risk area (Entry -> SL)
        {
          type: "rect",
          attrs: { x: x1, y: Math.min(yE, ySL), width: w, height: Math.max(6, Math.abs(ySL - yE)) },
          styles: { style: "stroke_fill", color: "rgba(239, 68, 68, 0.08)", borderColor: "rgba(239, 68, 68, 0.58)", borderSize: 1, borderStyle: "dashed", borderDashedValue: [4, 3] },
        },
        // Entry line
        {
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y: yE }, { x: x2, y: yE }] },
          styles: { color: "#06b6d4", size: 1.6 },
        },
        // TP1 inner guide
        {
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y: yTP1 }, { x: x2, y: yTP1 }] },
          styles: { color: "rgba(34, 197, 94, 0.78)", size: 1.2, style: "dashed", dashedValue: [4, 3] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: yE + (offs.entry ?? 0), text: `ENTRY ${fmtP(ext.entry)} · 1:${ext.riskReward}`, align: "right", baseline: "middle" },
          styles: { style: "fill", color: "#ffffff", size: 11, weight: "bold", family: '"IBM Plex Mono", ui-monospace, monospace', backgroundColor: "rgba(8, 145, 178, 0.94)", paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: yTP1 + (offs.tp1 ?? 0), text: `TP1 ${fmtP(ext.tp1)}`, align: "right", baseline: "middle" },
          styles: { style: "fill", color: isLight ? "#15803d" : "#4ade80", size: 11, weight: "bold", family: '"IBM Plex Mono", ui-monospace, monospace', backgroundColor: isLight ? "rgba(240, 253, 244, 0.94)" : "rgba(10, 13, 22, 0.88)", borderColor: isLight ? "rgba(21,128,61,0.35)" : "rgba(52,211,153,0.40)", borderSize: 1, paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: yTP2 + (offs.tp2 ?? 0), text: `TP2 ${fmtP(ext.tp2)}`, align: "right", baseline: "middle" },
          styles: { style: "fill", color: "#ffffff", size: 11, weight: "bold", family: '"IBM Plex Mono", ui-monospace, monospace', backgroundColor: isLight ? "rgba(21, 128, 61, 0.94)" : "rgba(22, 163, 74, 0.92)", paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: ySL + (offs.sl ?? 0), text: `SL ${fmtP(ext.stopLoss)}`, align: "right", baseline: "middle" },
          styles: { style: "fill", color: "#ffffff", size: 11, weight: "bold", family: '"IBM Plex Mono", ui-monospace, monospace', backgroundColor: isLight ? "rgba(185, 28, 28, 0.94)" : "rgba(220, 38, 38, 0.92)", paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
        },
      ];
    },
  });

  function formatCompactVol(vol: number): string {
    if (!Number.isFinite(vol) || vol <= 0) return "0";
    if (vol >= 1e9) return `${(vol / 1e9).toFixed(2)}B`;
    if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
    if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
    return `${Math.round(vol)}`;
  }

  function formatDurationShort(ms: number): string {
    const totalMin = Math.max(0, Math.round(ms / 60000));
    if (totalMin < 60) return `${totalMin}m`;
    const hrs = Math.floor(totalMin / 60);
    if (hrs < 24) return `${hrs}h ${totalMin % 60}m`;
    const days = Math.floor(hrs / 24);
    return `${days}d ${hrs % 24}h`;
  }

  function summarizeRangeFromChart(chart: any, ts1: number, ts2: number): { bars: number; vol: number; dur: string } {
    const lo = Math.min(ts1, ts2);
    const hi = Math.max(ts1, ts2);
    const list = (chart?.getDataList?.() ?? []) as Array<{ timestamp: number; volume?: number }>;
    let bars = 0;
    let vol = 0;
    for (const b of list) {
      if (b.timestamp >= lo && b.timestamp <= hi) {
        bars++;
        vol += b.volume ?? 0;
      }
    }
    return { bars, vol, dur: formatDurationShort(hi - lo) };
  }

  function buildArrowTip(from: { x: number; y: number }, to: { x: number; y: number }, color: string, size = 1.5) {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const len = Math.hypot(dx, dy);
    if (len < 6) return null;
    const ux = dx / len;
    const uy = dy / len;
    const headLen = Math.max(8, size * 4.5);
    const halfW = headLen * 0.42;
    return {
      type: "polygon",
      ignoreEvent: true,
      attrs: {
        coordinates: [
          to,
          { x: to.x - ux * headLen + uy * halfW, y: to.y - uy * headLen - ux * halfW },
          { x: to.x - ux * headLen - uy * halfW, y: to.y - uy * headLen + ux * halfW },
        ],
      },
      styles: { style: "fill", color },
    };
  }

  function buildArrowHeadFigures(
    p1: { x: number; y: number },
    p2: { x: number; y: number },
    arrowHead: "none" | "end" | "both" | undefined,
    color: string,
    size = 1.5
  ): any[] {
    if (!arrowHead || arrowHead === "none") return [];
    const out: any[] = [];
    const endTip = buildArrowTip(p1, p2, color, size);
    if (endTip) out.push(endTip);
    if (arrowHead === "both") {
      const startTip = buildArrowTip(p2, p1, color, size);
      if (startTip) out.push(startTip);
    }
    return out;
  }

  kc.registerOverlay({
    name: "mxHorizontalLine",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const y = coordinates[0].y;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        label?: string;
        symbol?: string;
        textAlign?: "start" | "center" | "end";
        textVAlign?: "top" | "middle" | "bottom";
        fontSize?: number;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const val = Number(overlay.points?.[0]?.value ?? 0);
      const rawLabel = (ext.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      const label = stripDuplicatePriceSuffix(rawLabel);
      const figs: any[] = [
        {
          type: "line",
          attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { color: "rgba(255,255,255,0.004)", size: Math.max(16, size + 12), style: "solid" },
        },
      ];
      if (ext.isSelected) {
        figs.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: { color: "rgba(139, 92, 246, 0.35)", size: Math.max(6, size + 4), style: "solid" },
        });
      }
      figs.push({
        type: "line",
        attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
        styles: { color, size: ext.isSelected ? Math.max(2, size + 0.5) : size, style, dashedValue },
      });
      if (label) {
        const align = ext.textAlign === "center" ? "center" : ext.textAlign === "end" ? "right" : "left";
        const xPos = align === "center" ? bounding.width / 2 : align === "right" ? Math.max(12, bounding.width - 12) : 12;
        const yOff = ext.textVAlign === "middle" ? 0 : ext.textVAlign === "bottom" ? 13 : -12;
        const formattedPrice = Number.isFinite(val)
          ? formatDrawingPrice(val, ext.symbol, chart?.getSymbol?.()?.pricePrecision)
          : "";
        const priceSuffix =
          formattedPrice && !labelAlreadyContainsPrice(label, formattedPrice)
            ? ` (${formattedPrice})`
            : "";
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: xPos,
            y: y + yOff,
            text: `${label}${priceSuffix}`,
            align,
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: ext.fontSize ?? 11,
            weight: "bold",
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (!coordinates.length || !isYAxisBadgeEnabled(overlay)) return [];
      const val = Number(overlay.points?.[0]?.value);
      if (!Number.isFinite(val)) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const badge = buildYAxisPriceBadge({
        y: coordinates[0].y,
        price: val,
        color,
        symbol: ext.symbol,
        chart,
        bounding,
        yAxis,
      });
      return badge ? [badge] : [];
    },
  });

  kc.registerOverlay({
    name: "mxVerticalLine",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const x = coordinates[0].x;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        label?: string;
        textVAlign?: "top" | "middle" | "bottom";
        fontSize?: number;
      };
      const label = (ext.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      const figs: any[] = [
        {
          type: "line",
          attrs: { coordinates: [{ x, y: 0 }, { x, y: bounding.height }] },
          styles: { color, size, style, dashedValue },
        },
      ];
      if (label) {
        const yPos = ext.textVAlign === "middle" ? bounding.height / 2 : ext.textVAlign === "bottom" ? Math.max(20, bounding.height - 22) : 22;
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: x + 6, y: yPos, text: label, align: "left", baseline: "middle" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: ext.fontSize ?? 11,
            weight: "bold",
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (!coordinates.length) return [];
      const ts = Number(overlay.points?.[0]?.timestamp);
      if (!Number.isFinite(ts) || ts <= 0) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const badge = buildXAxisDateBadge({ x: coordinates[0].x, timestamp: ts, color, chart, bounding });
      return badge ? [badge] : [];
    },
  });

  function buildLineMidHandle(p1: { x: number; y: number }, p2: { x: number; y: number }, color: string, active: boolean) {
    return {
      type: "circle",
      attrs: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2, r: active ? 5 : 3.8 },
      styles: {
        style: "stroke_fill",
        color: active ? "#ffffff" : `${color}cc`,
        borderColor: color,
        borderSize: active ? 2 : 1.4,
      },
    };
  }

  function buildLiveLineAxisYFigures(params: { chart: any; coordinates: any[]; bounding: any; overlay: any; yAxis: any }) {
    const { chart, coordinates, bounding, overlay, yAxis } = params;
    const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
      symbol?: string;
      isHovered?: boolean;
      isSelected?: boolean;
    };
    const isDrawing = typeof overlay.currentStep === "number" && typeof overlay.totalStep === "number" && overlay.currentStep < overlay.totalStep;
    if (!isDrawing && !ext.isHovered) return [];
    if (!isYAxisBadgeEnabled(overlay)) return [];
    const color = (overlay.styles as any)?.line?.color || "#7c3aed";
    const figs: any[] = [];
    coordinates.forEach((c, idx) => {
      const val = Number(overlay.points?.[idx]?.value);
      if (Number.isFinite(val)) {
        const b = buildYAxisPriceBadge({ y: c.y, price: val, color, symbol: ext.symbol, chart, bounding, yAxis });
        if (b) figs.push(b);
      }
    });
    return figs;
  }

  function buildLiveLineAxisXFigures(params: { chart: any; coordinates: any[]; bounding: any; overlay: any }) {
    const { chart, coordinates, bounding, overlay } = params;
    const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
      isHovered?: boolean;
    };
    const isDrawing = typeof overlay.currentStep === "number" && typeof overlay.totalStep === "number" && overlay.currentStep < overlay.totalStep;
    if (!isDrawing && !ext.isHovered) return [];
    const color = (overlay.styles as any)?.line?.color || "#7c3aed";
    const figs: any[] = [];
    coordinates.forEach((c, idx) => {
      const ts = Number(overlay.points?.[idx]?.timestamp);
      if (Number.isFinite(ts) && ts > 0) {
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) figs.push(b);
      }
    });
    return figs;
  }

  kc.registerOverlay({
    name: "mxArrowSegment",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        arrowHead?: "none" | "end" | "both";
        showStats?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const figs: any[] = [
        {
          type: "line",
          attrs: { coordinates: [p1, p2] },
          styles: { color: "rgba(255,255,255,0.004)", size: Math.max(16, size + 12), style: "solid" },
        },
        ...(ext.isSelected
          ? [
              {
                type: "line",
                ignoreEvent: true,
                attrs: { coordinates: [p1, p2] },
                styles: { color: "rgba(139, 92, 246, 0.35)", size: Math.max(6, size + 4), style: "solid" },
              },
              {
                type: "circle",
                ignoreEvent: true,
                attrs: { x: p1.x, y: p1.y, r: 5 },
                styles: { style: "stroke_fill", color: "#ffffff", borderColor: "#8b5cf6", borderSize: 2 },
              },
              {
                type: "circle",
                ignoreEvent: true,
                attrs: { x: p2.x, y: p2.y, r: 5 },
                styles: { style: "stroke_fill", color: "#ffffff", borderColor: "#8b5cf6", borderSize: 2 },
              },
            ]
          : []),
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size: ext.isSelected ? Math.max(2, size + 0.5) : size, style, dashedValue } },
        ...buildArrowHeadFigures(p1, p2, ext.arrowHead, color, size),
        buildLineMidHandle(p1, p2, color, Boolean(ext.isSelected || ext.isHovered)),
      ];
      if (ext.showStats) {
        const stats = computeTrendlineStats({
          p1Px: p1,
          p2Px: p2,
          v1: Number(overlay.points?.[0]?.value ?? 0),
          v2: Number(overlay.points?.[1]?.value ?? 0),
          ts1: Number(overlay.points?.[0]?.timestamp ?? 0),
          ts2: Number(overlay.points?.[1]?.timestamp ?? 0),
          dataIndex1: overlay.points?.[0]?.dataIndex,
          dataIndex2: overlay.points?.[1]?.dataIndex,
          chart,
          symbol: ext.symbol,
        });
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: (p1.x + p2.x) / 2,
            y: (p1.y + p2.y) / 2 - 14,
            text: stats.badgeText,
            align: "center",
          },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: buildLiveLineAxisYFigures,
    createXAxisFigures: buildLiveLineAxisXFigures,
  });

  kc.registerOverlay({
    name: "mxRayArrow2pt",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const dx = p2.x - p1.x;
      const dy = p2.y - p1.y;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        arrowHead?: "none" | "end" | "both";
        showStats?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const len = Math.max(1e-6, Math.hypot(dx, dy));
      const scale = Math.max(bounding.width, bounding.height) * 2;
      const leftPt = { x: p1.x - (dx / len) * scale, y: p1.y - (dy / len) * scale };
      const rightPt = { x: p2.x + (dx / len) * scale, y: p2.y + (dy / len) * scale };
      const figs: any[] = [
        {
          type: "line",
          attrs: { coordinates: [leftPt, rightPt] },
          styles: { color: "rgba(255,255,255,0.004)", size: Math.max(16, size + 12), style: "solid" },
        },
        ...(ext.isSelected
          ? [
              {
                type: "line",
                ignoreEvent: true,
                attrs: { coordinates: [leftPt, rightPt] },
                styles: { color: "rgba(139, 92, 246, 0.35)", size: Math.max(6, size + 4), style: "solid" },
              },
              {
                type: "circle",
                ignoreEvent: true,
                attrs: { x: p1.x, y: p1.y, r: 5 },
                styles: { style: "stroke_fill", color: "#ffffff", borderColor: "#8b5cf6", borderSize: 2 },
              },
              {
                type: "circle",
                ignoreEvent: true,
                attrs: { x: p2.x, y: p2.y, r: 5 },
                styles: { style: "stroke_fill", color: "#ffffff", borderColor: "#8b5cf6", borderSize: 2 },
              },
            ]
          : []),
        { type: "line", attrs: { coordinates: [leftPt, rightPt] }, styles: { color, size: ext.isSelected ? Math.max(2, size + 0.5) : size, style, dashedValue } },
        ...buildArrowHeadFigures(p1, p2, ext.arrowHead, color, size),
        buildLineMidHandle(p1, p2, color, Boolean(ext.isSelected || ext.isHovered)),
      ];
      if (ext.showStats) {
        const stats = computeTrendlineStats({
          p1Px: p1,
          p2Px: p2,
          v1: Number(overlay.points?.[0]?.value ?? 0),
          v2: Number(overlay.points?.[1]?.value ?? 0),
          ts1: Number(overlay.points?.[0]?.timestamp ?? 0),
          ts2: Number(overlay.points?.[1]?.timestamp ?? 0),
          dataIndex1: overlay.points?.[0]?.dataIndex,
          dataIndex2: overlay.points?.[1]?.dataIndex,
          chart,
          symbol: ext.symbol,
        });
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 - 14, text: stats.badgeText, align: "center" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: buildLiveLineAxisYFigures,
    createXAxisFigures: buildLiveLineAxisXFigures,
  });

  kc.registerOverlay({
    name: "mxRayArrow1pt",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const [p1] = coordinates;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        axis?: "horizontal" | "vertical";
        arrowHead?: "none" | "end" | "both";
        label?: string;
        symbol?: string;
        textAlign?: "start" | "center" | "end";
        textVAlign?: "top" | "middle" | "bottom";
        fontSize?: number;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const isVert = ext.axis === "vertical";
      const endPt = isVert ? { x: p1.x, y: 0 } : { x: bounding.width, y: p1.y };
      const figs: any[] = [
        {
          type: "line",
          attrs: { coordinates: [p1, endPt] },
          styles: { color: "rgba(255,255,255,0.004)", size: Math.max(16, size + 12), style: "solid" },
        },
        ...(ext.isSelected
          ? [
              {
                type: "line",
                ignoreEvent: true,
                attrs: { coordinates: [p1, endPt] },
                styles: { color: "rgba(139, 92, 246, 0.35)", size: Math.max(6, size + 4), style: "solid" },
              },
              {
                type: "circle",
                ignoreEvent: true,
                attrs: { x: p1.x, y: p1.y, r: 5 },
                styles: { style: "stroke_fill", color: "#ffffff", borderColor: "#8b5cf6", borderSize: 2 },
              },
            ]
          : []),
        { type: "line", attrs: { coordinates: [p1, endPt] }, styles: { color, size: ext.isSelected ? Math.max(2, size + 0.5) : size, style, dashedValue } },
        ...buildArrowHeadFigures(p1, endPt, ext.arrowHead, color, size),
      ];
      const rawLabel = (ext.label || "").trim();
      const label = stripDuplicatePriceSuffix(rawLabel);
      if (label) {
        if (isVert) {
          const yPos = ext.textVAlign === "middle" ? p1.y / 2 : ext.textVAlign === "bottom" ? Math.max(20, p1.y - 16) : 22;
          figs.push({
            type: "text",
            ignoreEvent: true,
            attrs: { x: p1.x + 6, y: yPos, text: label, align: "left", baseline: "middle" },
            styles: {
              style: "fill",
              color: getContrastTextColor(color),
              size: ext.fontSize ?? 11,
              weight: "bold",
              backgroundColor: color,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 4,
            },
          });
        } else {
          const align = ext.textAlign === "center" ? "center" : ext.textAlign === "end" ? "right" : "left";
          const spanW = Math.max(24, bounding.width - p1.x);
          const xPos = align === "center" ? p1.x + spanW / 2 : align === "right" ? Math.max(p1.x + 8, bounding.width - 12) : p1.x + 8;
          const yOff = ext.textVAlign === "middle" ? 0 : ext.textVAlign === "bottom" ? 13 : -12;
          const val = Number(overlay.points?.[0]?.value ?? 0);
          const formattedPrice = Number.isFinite(val)
            ? formatDrawingPrice(val, ext.symbol, chart?.getSymbol?.()?.pricePrecision)
            : "";
          const priceSuffix =
            formattedPrice && !labelAlreadyContainsPrice(label, formattedPrice)
              ? ` (${formattedPrice})`
              : "";
          figs.push({
            type: "text",
            ignoreEvent: true,
            attrs: { x: xPos, y: p1.y + yOff, text: `${label}${priceSuffix}`, align, baseline: "middle" },
            styles: {
              style: "fill",
              color: getContrastTextColor(color),
              size: ext.fontSize ?? 11,
              weight: "bold",
              backgroundColor: color,
              paddingLeft: 6,
              paddingRight: 6,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 4,
            },
          });
        }
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        axis?: "horizontal" | "vertical";
        symbol?: string;
      };
      if (ext.axis === "vertical" || !coordinates.length || !isYAxisBadgeEnabled(overlay)) return [];
      const val = Number(overlay.points?.[0]?.value);
      if (!Number.isFinite(val)) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const badge = buildYAxisPriceBadge({ y: coordinates[0].y, price: val, color, symbol: ext.symbol, chart, bounding, yAxis });
      return badge ? [badge] : [];
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        axis?: "horizontal" | "vertical";
      };
      if (ext.axis !== "vertical" || !coordinates.length) return [];
      const ts = Number(overlay.points?.[0]?.timestamp);
      if (!Number.isFinite(ts) || ts <= 0) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const badge = buildXAxisDateBadge({ x: coordinates[0].x, timestamp: ts, color, chart, bounding });
      return badge ? [badge] : [];
    },
  });

  kc.registerOverlay({
    name: "priceRange",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const width = Math.abs(p2.x - p1.x);
      const height = Math.abs(p2.y - p1.y);
      const v1 = overlay.points[0]?.value ?? 0;
      const v2 = overlay.points[1]?.value ?? 0;
      const diff = v2 - v1;
      const pct = v1 !== 0 ? (diff / v1) * 100 : 0;
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number } } | undefined)?.line;
      const color =
        lineStyle?.color && lineStyle.color !== "#7c3aed"
          ? lineStyle.color
          : diff >= 0
          ? "#22c55e"
          : "#ef4444";
      const borderSize = lineStyle?.size || 1;
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { label?: string; symbol?: string }) : {};
      const customLabel = (typeof overlay.extendData === "string" ? overlay.extendData : extObj.label || "").trim();
      const { bars, vol, dur } = summarizeRangeFromChart(
        chart,
        Number(overlay.points[0]?.timestamp ?? 0),
        Number(overlay.points[1]?.timestamp ?? 0)
      );
      const diffStr = `${diff >= 0 ? "+" : "-"}${formatDrawingPrice(Math.abs(diff), extObj.symbol, chart?.getSymbol?.()?.pricePrecision)}`;
      const summary = `${diffStr} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%)${bars > 0 ? ` · ${bars} bars (${dur}) · Vol ${formatCompactVol(vol)}` : ""}`;
      const isLight =
        typeof document !== "undefined" &&
        document.documentElement.getAttribute("data-theme") === "light";
      const badgeBg = isLight ? "rgba(255,255,255,0.92)" : "rgba(19,19,21,0.85)";
      return [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: {
            style: "stroke_fill",
            color: `${color}22`,
            borderColor: color,
            borderSize,
          },
        },
        {
          type: "text",
          attrs: {
            x: x + 6,
            y: y + 6,
            text: customLabel ? `${customLabel} · ${summary}` : summary,
          },
          styles: {
            style: "fill",
            color,
            size: 11,
            backgroundColor: badgeBg,
          },
        },
      ];
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const v1 = Number(overlay.points?.[0]?.value ?? 0);
      const v2 = Number(overlay.points?.[1]?.value ?? 0);
      const lineCol = (overlay.styles as any)?.line?.color;
      const color = lineCol && lineCol !== "#7c3aed" ? lineCol : v2 >= v1 ? "#22c55e" : "#ef4444";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const out: any[] = [];
      const b1 = buildYAxisPriceBadge({ y: coordinates[0].y, price: v1, color, symbol: extObj.symbol, chart, bounding, yAxis });
      const b2 = buildYAxisPriceBadge({ y: coordinates[1].y, price: v2, color, symbol: extObj.symbol, chart, bounding, yAxis });
      if (b1) out.push(b1);
      if (b2) out.push(b2);
      return out;
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const out: any[] = [];
      coordinates.slice(0, 2).forEach((c, idx) => {
        const ts = Number(overlay.points?.[idx]?.timestamp ?? 0);
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) out.push(b);
      });
      return out;
    },
  });

  kc.registerOverlay({
    name: "longShortPosition",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2, p3] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const width = Math.max(48, Math.abs(p2.x - p1.x));
      const entryPrice = Number(overlay.points?.[0]?.value ?? 0);
      const targetPrice = Number(overlay.points?.[1]?.value ?? 0);
      const isLong = targetPrice >= entryPrice;
      const entryY = p1.y;
      const targetY = p2.y;
      const riskHeight = Math.max(16, Math.abs(targetY - entryY) * 0.5);
      const stopY = p3 ? p3.y : isLong ? entryY + riskHeight : entryY - riskHeight;
      const stopPrice =
        overlay.points?.[2]?.value !== undefined && Number.isFinite(Number(overlay.points[2].value))
          ? Number(overlay.points[2].value)
          : isLong
            ? entryPrice - Math.abs(targetPrice - entryPrice) * 0.5
            : entryPrice + Math.abs(targetPrice - entryPrice) * 0.5;
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const borderSize = lineStyle?.size || 1;
      const borderStyle = lineStyle?.style === "dashed" ? "dashed" : "solid";
      const extObj =
        typeof overlay.extendData === "object" && overlay.extendData !== null
          ? (overlay.extendData as { label?: string; riskPct?: number; accountBalance?: number; symbol?: string })
          : { label: typeof overlay.extendData === "string" ? overlay.extendData : "" };
      const sizing = computePositionSizing({
        entry: entryPrice,
        tp: targetPrice,
        sl: stopPrice,
        accountBalance: extObj.accountBalance ?? 10000,
        riskPct: extObj.riskPct ?? 1,
        side: isLong ? "long" : "short",
      });
      const customLabel = (extObj.label || "").trim();
      const qtyStr = sizing.qty > 0 ? ` · Qty ${sizing.qty >= 100 ? sizing.qty.toFixed(1) : sizing.qty.toFixed(4)}` : "";
      const tagText = `${isLong ? "LONG" : "SHORT"} 1:${sizing.rr.toFixed(2)} (${extObj.riskPct ?? 1}%)${qtyStr}`;
      const tpBadge = `TP +${sizing.tpPct.toFixed(2)}%`;
      const slBadge = `SL -${sizing.slPct.toFixed(2)}%`;
      return [
        {
          type: "rect",
          attrs: {
            x,
            y: Math.min(entryY, targetY),
            width,
            height: Math.max(4, Math.abs(targetY - entryY)),
          },
          styles: {
            style: "stroke_fill",
            color: "rgba(34, 197, 94, 0.16)",
            borderColor: "#22c55e",
            borderSize,
            borderStyle,
          },
        },
        {
          type: "rect",
          attrs: {
            x,
            y: Math.min(entryY, stopY),
            width,
            height: Math.max(4, Math.abs(stopY - entryY)),
          },
          styles: {
            style: "stroke_fill",
            color: "rgba(239, 68, 68, 0.16)",
            borderColor: "#ef4444",
            borderSize,
            borderStyle,
          },
        },
        {
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x, y: entryY }, { x: x + width, y: entryY }] },
          styles: { color: "#0891b2", size: Math.max(1.5, borderSize) },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: x + 6,
            y: entryY - 11,
            text: customLabel ? `${customLabel} · ${tagText}` : tagText,
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "#0891b2",
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x + width - 6, y: isLong ? targetY + 11 : targetY - 11, text: tpBadge, align: "right", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "#16a34a",
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: x + width - 6, y: isLong ? stopY - 11 : stopY + 11, text: slBadge, align: "right", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "#dc2626",
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        },
      ];
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const [p1, p2, p3] = coordinates;
      const entry = Number(overlay.points?.[0]?.value);
      const tp = Number(overlay.points?.[1]?.value);
      const isLong = tp >= entry;
      const riskHeight = Math.max(16, Math.abs(p2.y - p1.y) * 0.5);
      const stopY = p3 ? p3.y : isLong ? p1.y + riskHeight : p1.y - riskHeight;
      const sl =
        overlay.points?.[2]?.value !== undefined && Number.isFinite(Number(overlay.points[2].value))
          ? Number(overlay.points[2].value)
          : isLong
            ? entry - Math.abs(tp - entry) * 0.5
            : entry + Math.abs(tp - entry) * 0.5;
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const out: any[] = [];
      const bTp = buildYAxisPriceBadge({ y: p2.y, price: tp, color: "#16a34a", symbol: extObj.symbol, chart, bounding, yAxis, prefix: "TP" });
      const bEnt = buildYAxisPriceBadge({ y: p1.y, price: entry, color: "#0891b2", symbol: extObj.symbol, chart, bounding, yAxis, prefix: "ENTRY" });
      const bSl = buildYAxisPriceBadge({ y: stopY, price: sl, color: "#dc2626", symbol: extObj.symbol, chart, bounding, yAxis, prefix: "SL" });
      if (bTp) out.push(bTp);
      if (bEnt) out.push(bEnt);
      if (bSl) out.push(bSl);
      return out;
    },
  });

  kc.registerOverlay({
    name: "rectZone",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] }; rect?: { color?: string } } | undefined)?.line;
      const rectStyle = (overlay.styles as { rect?: { color?: string } } | undefined)?.rect;
      const color = lineStyle?.color || "#7c3aed";
      const borderSize = lineStyle?.size || 1;
      const borderStyle = lsToBorder(lineStyle?.style);
      const extObj =
        typeof overlay.extendData === "object" && overlay.extendData !== null
          ? (overlay.extendData as {
              label?: string;
              extendLeft?: boolean;
              extendRight?: boolean;
              textAlign?: "start" | "center" | "end";
              textVAlign?: "top" | "middle" | "bottom";
              fontSize?: number;
              showMidline?: boolean;
              showStats?: boolean;
              symbol?: string;
              isSelected?: boolean;
              isHovered?: boolean;
            })
          : { label: typeof overlay.extendData === "string" ? overlay.extendData : "" };
      const rawX1 = Math.min(p1.x, p2.x);
      const rawX2 = Math.max(p1.x, p2.x);
      const x = extObj.extendLeft ? 0 : rawX1;
      const rightEdge = extObj.extendRight ? bounding.width : rawX2;
      const width = Math.max(2, rightEdge - x);
      const y = Math.min(p1.y, p2.y);
      const height = Math.max(2, Math.abs(p2.y - p1.y));
      const figures: any[] = [
        {
          type: "rect",
          attrs: { x, y, width, height },
          styles: {
            style: "stroke_fill",
            color: rectStyle?.color || `${color}24`,
            borderColor: color,
            borderSize,
            borderStyle,
          },
        },
      ];
      if (extObj.showMidline) {
        const midY = y + height / 2;
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x, y: midY }, { x: x + width, y: midY }] },
          styles: { color, size: 1, style: "dashed", dashedValue: [5, 4] },
        });
      }
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const showRangeTag = Boolean(extObj.showStats || extObj.isSelected || extObj.isHovered);
      const customLabel = (extObj.label || "").trim();
      const rangeStr = showRangeTag && v0 > 0 && v1 > 0
        ? `Δ ${formatDrawingPrice(Math.abs(v1 - v0), extObj.symbol, chart?.getSymbol?.()?.pricePrecision)} (${(((Math.abs(v1 - v0)) / Math.min(v0, v1)) * 100).toFixed(2)}%)`
        : "";
      const textOut = customLabel && rangeStr ? `${customLabel} · ${rangeStr}` : customLabel || rangeStr;
      if (textOut) {
        const labelX =
          extObj.textAlign === "center"
            ? x + width / 2
            : extObj.textAlign === "end"
            ? x + width - 6
            : x + 6;
        const labelY =
          extObj.textVAlign === "middle"
            ? y + height / 2
            : extObj.textVAlign === "bottom"
            ? y + height - 10
            : y + 10;
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: labelX,
            y: labelY,
            text: textOut,
            align: extObj.textAlign === "center" ? "center" : extObj.textAlign === "end" ? "right" : "left",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: extObj.fontSize ?? 11,
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        });
      }
      return figures;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const v0 = Number(overlay.points?.[0]?.value);
      const v1 = Number(overlay.points?.[1]?.value);
      if (!Number.isFinite(v0) || !Number.isFinite(v1)) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const out: any[] = [];
      const b0 = buildYAxisPriceBadge({ y: coordinates[0].y, price: v0, color, symbol: extObj.symbol, chart, bounding, yAxis });
      const b1 = buildYAxisPriceBadge({ y: coordinates[1].y, price: v1, color, symbol: extObj.symbol, chart, bounding, yAxis });
      if (b0) out.push(b0);
      if (b1 && Math.abs(coordinates[1].y - coordinates[0].y) > 4) out.push(b1);
      return out;
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { isSelected?: boolean; isHovered?: boolean }) : {};
      const isDrawing = typeof overlay.currentStep === "number" && typeof overlay.totalStep === "number" && overlay.currentStep < overlay.totalStep;
      if (coordinates.length < 2 || (!isDrawing && !extObj.isSelected && !extObj.isHovered)) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const out: any[] = [];
      coordinates.slice(0, 2).forEach((c, idx) => {
        const ts = Number(overlay.points?.[idx]?.timestamp ?? 0);
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) out.push(b);
      });
      return out;
    },
  });

  function lsToBorder(s?: string): "dashed" | "solid" {
    return s === "dashed" ? "dashed" : "solid";
  }

  kc.registerOverlay({
    name: "elliottWave",
    totalStep: 6,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const lineStyle = (overlay.styles as { line?: { color?: string; size?: number } } | undefined)?.line;
      const color = lineStyle?.color || "#7c3aed";
      const size = lineStyle?.size || 2;
      const extObj = typeof overlay.extendData === "object" && overlay.extendData !== null ? (overlay.extendData as { label?: string; degree?: string }) : { label: String(overlay.extendData ?? "") };
      const customLabel = (extObj.label || "").trim();
      const degree = extObj.degree || "";
      const isMicro = degree.includes("Micro") || degree.includes("Minuette") || degree.includes("Subminuette") || degree.includes("Miniscule");
      const isSuper = degree.includes("Grand") || degree.includes("Super") || degree.includes("Millennium");
      const figures: any[] = [
        {
          type: "line",
          attrs: { coordinates },
          styles: { color, size },
        },
      ];
      coordinates.forEach((c, idx) => {
        const n = `${idx}`;
        const tag = isSuper ? `[((${n}))]` : isMicro ? `${n}` : `(${n})`;
        const prevY = idx > 0 ? coordinates[idx - 1].y : coordinates[idx + 1]?.y ?? c.y;
        const nextY = idx + 1 < coordinates.length ? coordinates[idx + 1].y : c.y;
        const isPeak = c.y <= prevY && c.y <= nextY;
        figures.push({
          type: "text",
          attrs: { x: c.x, y: isPeak ? c.y - 16 : c.y + 8, text: tag, align: "center" },
          styles: { style: "fill", color, size: isSuper ? 12 : 11, backgroundColor: "transparent" },
        });
      });
      if (customLabel && coordinates[0]) {
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: coordinates[0].x + 14, y: coordinates[0].y - 12, text: customLabel },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            backgroundColor: color,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "elliottABC",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#3b82f6";
      const size = ls?.size || 2;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData !== null ? (overlay.extendData as { label?: string; degree?: string }) : {};
      const customLabel = (extObj.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      const degree = extObj.degree || "";
      const isMicro = degree.includes("Micro") || degree.includes("Minuette") || degree.includes("Subminuette") || degree.includes("Miniscule");
      const isSuper = degree.includes("Grand") || degree.includes("Super") || degree.includes("Millennium");
      const rawLabels = ["0", "A", "B", "C"];
      const figures: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size, style, dashedValue: [6, 4] } }];
      coordinates.forEach((c, idx) => {
        const sym = rawLabels[idx] ?? `${idx}`;
        const tag = isSuper ? `[((${sym}))]` : isMicro ? sym.toLowerCase() : `(${sym})`;
        const prevY = idx > 0 ? coordinates[idx - 1].y : coordinates[idx + 1]?.y ?? c.y;
        const nextY = idx + 1 < coordinates.length ? coordinates[idx + 1].y : c.y;
        const isPeak = c.y <= prevY && c.y <= nextY;
        figures.push({
          type: "text",
          attrs: { x: c.x, y: isPeak ? c.y - 16 : c.y + 8, text: tag, align: "center" },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      if (customLabel && coordinates[0]) {
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: coordinates[0].x + 14, y: coordinates[0].y - 12, text: customLabel },
          styles: { style: "fill", color: "#fff", size: 10, backgroundColor: color, paddingLeft: 4, paddingRight: 4, borderRadius: 3 },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "elliottWXY",
    totalStep: 5,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#a855f7";
      const size = ls?.size || 2;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData !== null ? (overlay.extendData as { label?: string; degree?: string }) : {};
      const customLabel = (extObj.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      const degree = extObj.degree || "";
      const isMicro = degree.includes("Micro") || degree.includes("Minuette") || degree.includes("Subminuette") || degree.includes("Miniscule");
      const isSuper = degree.includes("Grand") || degree.includes("Super") || degree.includes("Millennium");
      const rawLabels = ["0", "W", "X", "Y", "Z"];
      const figures: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size, style, dashedValue: [6, 4] } }];
      coordinates.forEach((c, idx) => {
        const sym = rawLabels[idx] ?? "";
        const tag = sym ? (isSuper ? `[((${sym}))]` : isMicro ? sym.toLowerCase() : `(${sym})`) : "";
        const prevY = idx > 0 ? coordinates[idx - 1].y : coordinates[idx + 1]?.y ?? c.y;
        const nextY = idx + 1 < coordinates.length ? coordinates[idx + 1].y : c.y;
        const isPeak = c.y <= prevY && c.y <= nextY;
        figures.push({
          type: "text",
          attrs: { x: c.x, y: isPeak ? c.y - 16 : c.y + 8, text: tag, align: "center" },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      if (customLabel && coordinates[0]) {
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: coordinates[0].x + 14, y: coordinates[0].y - 12, text: customLabel },
          styles: { style: "fill", color: "#fff", size: 10, backgroundColor: color, paddingLeft: 4, paddingRight: 4, borderRadius: 3 },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "mxHarmonic",
    totalStep: 6,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#ec4899";
      const size = ls?.size || 2;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const labels = ["X", "A", "B", "C", "D"];
      const figures: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size, style, dashedValue: [6, 4] } }];
      if (coordinates.length >= 3) {
        figures.push({
          type: "polygon",
          attrs: { coordinates: [coordinates[0], coordinates[1], coordinates[2]] },
          styles: { style: "fill", color: `${color}22` },
        });
      }
      if (coordinates.length >= 5) {
        figures.push({
          type: "polygon",
          attrs: { coordinates: [coordinates[2], coordinates[3], coordinates[4]] },
          styles: { style: "fill", color: `${color}22` },
        });
      }
      coordinates.forEach((c, idx) => {
        figures.push({
          type: "text",
          attrs: { x: c.x - 4, y: c.y - 12, text: labels[idx] ?? "" },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      return figures;
    },
  });

  kc.registerOverlay({
    name: "mxCircle",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c1, c2] = coordinates;
      const r = Math.max(4, Math.hypot(c2.x - c1.x, c2.y - c1.y));
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#3b82f6";
      const size = ls?.size || 1.5;
      return [
        {
          type: "circle",
          attrs: { x: c1.x, y: c1.y, r },
          styles: { style: "stroke_fill", color: `${color}22`, borderColor: color, borderSize: size, borderStyle: ls?.style === "dashed" ? "dashed" : "solid" },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxTriangle",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#f59e0b";
      const size = ls?.size || 1.5;
      const borderStyle = ls?.style === "dashed" ? "dashed" : "solid";
      if (coordinates.length === 2) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size, style: borderStyle } }];
      }
      return [
        {
          type: "polygon",
          attrs: { coordinates },
          styles: { style: "stroke_fill", color: `${color}24`, borderColor: color, borderSize: size, borderStyle },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxCrossLine",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const p = coordinates[0];
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#94a3b8";
      const size = ls?.size || 1.2;
      const style = ls?.style === "solid" ? "solid" : "dashed";
      const dashedValue = ls?.dashedValue ?? [5, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        label?: string;
        symbol?: string;
        fontSize?: number;
        isSelected?: boolean;
      };
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [{ x: 0, y: p.y }, { x: bounding.width, y: p.y }] }, styles: { color: "rgba(255,255,255,0.004)", size: Math.max(16, size + 12), style: "solid" } },
        { type: "line", attrs: { coordinates: [{ x: p.x, y: 0 }, { x: p.x, y: bounding.height }] }, styles: { color: "rgba(255,255,255,0.004)", size: Math.max(16, size + 12), style: "solid" } },
        ...(ext.isSelected
          ? [
              { type: "line", ignoreEvent: true, attrs: { coordinates: [{ x: 0, y: p.y }, { x: bounding.width, y: p.y }] }, styles: { color: "rgba(139, 92, 246, 0.35)", size: Math.max(6, size + 4), style: "solid" } },
              { type: "line", ignoreEvent: true, attrs: { coordinates: [{ x: p.x, y: 0 }, { x: p.x, y: bounding.height }] }, styles: { color: "rgba(139, 92, 246, 0.35)", size: Math.max(6, size + 4), style: "solid" } },
            ]
          : []),
        { type: "line", attrs: { coordinates: [{ x: 0, y: p.y }, { x: bounding.width, y: p.y }] }, styles: { color, size: ext.isSelected ? Math.max(2, size + 0.5) : size, style, dashedValue } },
        { type: "line", attrs: { coordinates: [{ x: p.x, y: 0 }, { x: p.x, y: bounding.height }] }, styles: { color, size: ext.isSelected ? Math.max(2, size + 0.5) : size, style, dashedValue } },
      ];
      const rawLabel = (ext.label || (typeof overlay.extendData === "string" ? overlay.extendData : "")).trim();
      const label = stripDuplicatePriceSuffix(rawLabel);
      if (label) {
        const val = Number(overlay.points?.[0]?.value ?? 0);
        const formattedPrice = Number.isFinite(val)
          ? formatDrawingPrice(val, ext.symbol, chart?.getSymbol?.()?.pricePrecision)
          : "";
        const priceSuffix =
          formattedPrice && !labelAlreadyContainsPrice(label, formattedPrice)
            ? ` (${formattedPrice})`
            : "";
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: p.x + 8, y: p.y - 12, text: `${label}${priceSuffix}`, align: "left", baseline: "middle" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: ext.fontSize ?? 11,
            weight: "bold",
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (!coordinates.length || !isYAxisBadgeEnabled(overlay)) return [];
      const val = Number(overlay.points?.[0]?.value);
      if (!Number.isFinite(val)) return [];
      const color = (overlay.styles as any)?.line?.color || "#94a3b8";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const badge = buildYAxisPriceBadge({ y: coordinates[0].y, price: val, color, symbol: ext.symbol, chart, bounding, yAxis });
      return badge ? [badge] : [];
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (!coordinates.length) return [];
      const ts = Number(overlay.points?.[0]?.timestamp);
      if (!Number.isFinite(ts) || ts <= 0) return [];
      const color = (overlay.styles as any)?.line?.color || "#94a3b8";
      const badge = buildXAxisDateBadge({ x: coordinates[0].x, timestamp: ts, color, chart, bounding });
      return badge ? [badge] : [];
    },
  });

  kc.registerOverlay({
    name: "mxPitchfork",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 3) return [{ type: "line", attrs: { coordinates }, styles: { color: "#3b82f6", size: 1.5 } }];
      const [p0, p1, p2] = coordinates;
      const mid = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
      const dx = mid.x - p0.x || 1;
      const dy = mid.y - p0.y;
      const slope = dy / dx;
      const farX = bounding.width;
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const extPoint = (start: { x: number; y: number }) => ({ x: farX, y: start.y + slope * (farX - start.x) });
      return [
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size: 1 } },
        { type: "line", attrs: { coordinates: [p0, extPoint(p0)] }, styles: { color, size: 1.5 } },
        { type: "line", attrs: { coordinates: [p1, extPoint(p1)] }, styles: { color, size: 1, style: "dashed" } },
        { type: "line", attrs: { coordinates: [p2, extPoint(p2)] }, styles: { color, size: 1, style: "dashed" } },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxGannBox",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.abs(p2.x - p1.x);
      const h = Math.abs(p2.y - p1.y);
      const color = (overlay.styles as any)?.line?.color || "#06b6d4";
      const figs: any[] = [
        { type: "rect", attrs: { x, y, width: w, height: h }, styles: { style: "stroke_fill", color: `${color}14`, borderColor: color, borderSize: 1 } },
        { type: "line", attrs: { coordinates: [{ x, y }, { x: x + w, y: y + h }] }, styles: { color, size: 1, style: "dashed" } },
        { type: "line", attrs: { coordinates: [{ x, y: y + h }, { x: x + w, y }] }, styles: { color, size: 1, style: "dashed" } },
      ];
      for (const f of [0.25, 0.5, 0.75]) {
        figs.push({ type: "line", attrs: { coordinates: [{ x, y: y + h * f }, { x: x + w, y: y + h * f }] }, styles: { color: `${color}88`, size: 1 } });
        figs.push({ type: "line", attrs: { coordinates: [{ x: x + w * f, y }, { x: x + w * f, y: y + h }] }, styles: { color: `${color}88`, size: 1 } });
      }
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxFibExtension",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      if (coordinates.length < 3) return [{ type: "line", attrs: { coordinates }, styles: { color: "#f59e0b", size: 1.5, style: "dashed" } }];
      const [p0, p1, p2] = coordinates;
      const ext = (overlay.extendData ?? {}) as {
        fibLevels?: Array<{ level: number; color?: string; dashed?: boolean; side?: "left" | "right" }>;
        fibReverse?: boolean;
        fibLogScale?: boolean;
        extendLeft?: boolean;
        extendRight?: boolean;
        symbol?: string;
      };
      const baseColor = (overlay.styles as any)?.line?.color || "#f59e0b";
      const levels =
        Array.isArray(ext.fibLevels) && ext.fibLevels.length > 0
          ? ext.fibLevels
          : [0, 0.382, 0.618, 1.0, 1.272, 1.618, 2.618].map((level) => ({
              level,
              color: baseColor,
              dashed: false,
              side: "left" as const,
            }));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const v2 = Number(overlay.points?.[2]?.value ?? 0);
      const logScale = isChartLogScale(chart, yAxis, overlay);
      const levelPrices = computeFibLevelPrices(
        v0,
        v1,
        levels.map((l) => l.level),
        { reverse: ext.fibReverse, logScale, isExtension: true, p2Value: v2 }
      );
      const minX = ext.extendLeft ? 0 : p2.x;
      const maxX = bounding.width;
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [p0, p1, p2] }, styles: { color: baseColor, size: 1, style: "dashed" } },
      ];
      const yRows = levelPrices.map((lp, idx) => {
        const y = yAxis && Number.isFinite(lp.price) ? yAxis.convertToPixel(lp.price) : p2.y + (p1.y - p0.y) * lp.ratio;
        return { y, price: lp.price, cfg: levels[idx] };
      });
      // Shaded bands between consecutive levels
      for (let i = 0; i < yRows.length - 1; i++) {
        const a = yRows[i];
        const b = yRows[i + 1];
        const bandCol = b.cfg.color || baseColor;
        figs.push({
          type: "rect",
          ignoreEvent: true,
          attrs: { x: minX, y: Math.min(a.y, b.y), width: Math.max(4, maxX - minX), height: Math.max(1, Math.abs(b.y - a.y)) },
          styles: { style: "fill", color: `${bandCol}${i % 2 === 0 ? "12" : "08"}` },
        });
      }
      const precision = chart?.getSymbol?.()?.pricePrecision;
      yRows.forEach(({ y, price, cfg }) => {
        const c = cfg.color || baseColor;
        const textRight = cfg.side === "right";
        const priceTxt = formatDrawingPrice(price, ext.symbol, precision);
        figs.push({
          type: "line",
          attrs: { coordinates: [{ x: minX, y }, { x: maxX, y }] },
          styles: {
            color: c,
            size: 1,
            style: cfg.dashed ? "dashed" : "solid",
            dashedValue: [5, 3],
          },
        });
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: textRight ? Math.max(minX + 8, maxX - 12) : minX + 6,
            y: y - 4,
            text: `${cfg.level.toFixed(3)} (${priceTxt})`,
            align: textRight ? "right" : "left",
          },
          styles: {
            style: "fill",
            color: c,
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "transparent",
          },
        });
      });
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 3 || !isYAxisBadgeEnabled(overlay) || !yAxis) return [];
      const ext = (overlay.extendData ?? {}) as {
        fibLevels?: Array<{ level: number; color?: string }>;
        fibReverse?: boolean;
        symbol?: string;
      };
      const baseColor = (overlay.styles as any)?.line?.color || "#f59e0b";
      const levels = Array.isArray(ext.fibLevels) && ext.fibLevels.length > 0
        ? ext.fibLevels
        : [0, 0.618, 1.0, 1.618].map((level) => ({ level, color: baseColor }));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const v2 = Number(overlay.points?.[2]?.value ?? 0);
      const levelPrices = computeFibLevelPrices(v0, v1, levels.map((l) => l.level), {
        reverse: ext.fibReverse,
        logScale: isChartLogScale(chart, yAxis, overlay),
        isExtension: true,
        p2Value: v2,
      });
      const out: any[] = [];
      let lastY = -999;
      levelPrices.forEach((lp, idx) => {
        const y = yAxis.convertToPixel(lp.price);
        if (Math.abs(y - lastY) < 16) return;
        lastY = y;
        const b = buildYAxisPriceBadge({
          y,
          price: lp.price,
          color: levels[idx]?.color || baseColor,
          symbol: ext.symbol,
          chart,
          bounding,
          yAxis,
        });
        if (b) out.push(b);
      });
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxCustomFib",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [p0, p1] = coordinates;
      const ext = (overlay.extendData ?? {}) as {
        fibLevels?: Array<{ level: number; color?: string; dashed?: boolean; side?: "left" | "right" }>;
        fibReverse?: boolean;
        fibLogScale?: boolean;
        extendLeft?: boolean;
        extendRight?: boolean;
        symbol?: string;
      };
      const baseColor = (overlay.styles as any)?.line?.color || "#7c3aed";
      const levels =
        Array.isArray(ext.fibLevels) && ext.fibLevels.length > 0
          ? ext.fibLevels
          : [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1.0].map((level) => ({
              level,
              color: baseColor,
              dashed: false,
              side: "left" as const,
            }));
      const minX = ext.extendLeft ? 0 : Math.min(p0.x, p1.x);
      const maxX = ext.extendRight ? bounding.width : Math.max(minX + 64, Math.min(bounding.width, Math.max(p0.x, p1.x)));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const logScale = isChartLogScale(chart, yAxis, overlay);
      const levelPrices = computeFibLevelPrices(
        v0,
        v1,
        levels.map((l) => l.level),
        { reverse: ext.fibReverse, logScale }
      );
      const figs: any[] = [
        { type: "line", attrs: { coordinates: [p0, p1] }, styles: { color: baseColor, size: 1, style: "dashed" } },
      ];
      const yRows = levelPrices.map((lp, idx) => {
        const y = yAxis && Number.isFinite(lp.price) ? yAxis.convertToPixel(lp.price) : p1.y + (p0.y - p1.y) * lp.ratio;
        return { y, price: lp.price, cfg: levels[idx] };
      });
      for (let i = 0; i < yRows.length - 1; i++) {
        const a = yRows[i];
        const b = yRows[i + 1];
        const bandCol = b.cfg.color || baseColor;
        figs.push({
          type: "rect",
          ignoreEvent: true,
          attrs: { x: minX, y: Math.min(a.y, b.y), width: Math.max(4, maxX - minX), height: Math.max(1, Math.abs(b.y - a.y)) },
          styles: { style: "fill", color: `${bandCol}${i % 2 === 0 ? "12" : "08"}` },
        });
      }
      const precision = chart?.getSymbol?.()?.pricePrecision;
      yRows.forEach(({ y, price, cfg }) => {
        const c = cfg.color || baseColor;
        const textRight = cfg.side === "right";
        const priceTxt = formatDrawingPrice(price, ext.symbol, precision);
        figs.push({
          type: "line",
          attrs: { coordinates: [{ x: minX, y }, { x: maxX, y }] },
          styles: {
            color: c,
            size: 1,
            style: cfg.dashed ? "dashed" : "solid",
            dashedValue: [4, 4],
          },
        });
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: textRight ? maxX - 6 : minX + 6,
            y: y - 4,
            text: `${cfg.level} (${priceTxt})`,
            align: textRight ? "right" : "left",
          },
          styles: {
            style: "fill",
            color: c,
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "transparent",
          },
        });
      });
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay) || !yAxis) return [];
      const ext = (overlay.extendData ?? {}) as {
        fibLevels?: Array<{ level: number; color?: string }>;
        fibReverse?: boolean;
        symbol?: string;
      };
      const baseColor = (overlay.styles as any)?.line?.color || "#7c3aed";
      const levels = Array.isArray(ext.fibLevels) && ext.fibLevels.length > 0
        ? ext.fibLevels
        : [0, 0.382, 0.5, 0.618, 0.786, 1.0].map((level) => ({ level, color: baseColor }));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const levelPrices = computeFibLevelPrices(v0, v1, levels.map((l) => l.level), {
        reverse: ext.fibReverse,
        logScale: isChartLogScale(chart, yAxis, overlay),
      });
      const out: any[] = [];
      let lastY = -999;
      levelPrices.forEach((lp, idx) => {
        const y = yAxis.convertToPixel(lp.price);
        if (Math.abs(y - lastY) < 16) return;
        lastY = y;
        const b = buildYAxisPriceBadge({
          y,
          price: lp.price,
          color: levels[idx]?.color || baseColor,
          symbol: ext.symbol,
          chart,
          bounding,
          yAxis,
        });
        if (b) out.push(b);
      });
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxFibTime",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const dx = p2.x - p1.x || 1;
      const color = (overlay.styles as any)?.line?.color || "#a855f7";
      const ratios = [0, 1, 1.618, 2.618, 4.236];
      const figs: any[] = [];
      ratios.forEach((r) => {
        const x = p1.x + dx * r;
        if (x >= 0 && x <= bounding.width) {
          figs.push({ type: "line", attrs: { coordinates: [{ x, y: 0 }, { x, y: bounding.height }] }, styles: { color, size: 1, style: "dashed" } });
          figs.push({ type: "text", attrs: { x: x + 4, y: 18, text: `${r}` }, styles: { style: "fill", color, size: 10, backgroundColor: "transparent" } });
        }
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxDateRange",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const w = Math.max(4, Math.abs(p2.x - p1.x));
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const t1 = Number(overlay.points[0]?.timestamp ?? 0);
      const t2 = Number(overlay.points[1]?.timestamp ?? 0);
      const { bars, vol, dur } = summarizeRangeFromChart(chart, t1, t2);
      const label = bars > 0 ? `${bars} bars · ${dur} · Vol ${formatCompactVol(vol)}` : dur;
      return [
        { type: "rect", attrs: { x, y: 0, width: w, height: bounding.height }, styles: { style: "stroke_fill", color: `${color}18`, borderColor: color, borderSize: 1 } },
        { type: "text", attrs: { x: x + w / 2, y: 24, text: label, align: "center" }, styles: { style: "fill", color: getContrastTextColor(color), size: 11, backgroundColor: color, paddingLeft: 6, paddingRight: 6, paddingTop: 2, paddingBottom: 2, borderRadius: 4 } },
      ];
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const out: any[] = [];
      coordinates.slice(0, 2).forEach((c, idx) => {
        const ts = Number(overlay.points?.[idx]?.timestamp ?? 0);
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) out.push(b);
      });
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxDatePriceRange",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.max(2, Math.abs(p2.x - p1.x));
      const h = Math.max(2, Math.abs(p2.y - p1.y));
      const v1 = Number(overlay.points[0]?.value ?? 0);
      const v2 = Number(overlay.points[1]?.value ?? 0);
      const diff = v2 - v1;
      const pct = v1 !== 0 ? (diff / Math.abs(v1)) * 100 : 0;
      const customColor = (overlay.styles as any)?.line?.color;
      const color = customColor && customColor !== "#7c3aed" ? customColor : diff >= 0 ? "#22c55e" : "#ef4444";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const { bars, vol, dur } = summarizeRangeFromChart(
        chart,
        Number(overlay.points[0]?.timestamp ?? 0),
        Number(overlay.points[1]?.timestamp ?? 0)
      );
      const midX = x + w / 2;
      const labelY = diff >= 0 ? y - 14 : y + h + 18;
      const tag = `${diff >= 0 ? "+" : "-"}${formatDrawingPrice(Math.abs(diff), extObj.symbol, chart?.getSymbol?.()?.pricePrecision)} (${pct >= 0 ? "+" : ""}${pct.toFixed(2)}%) | ${bars}b · ${dur} · Vol ${formatCompactVol(vol)}`;
      return [
        { type: "rect", attrs: { x, y, width: w, height: h }, styles: { style: "stroke_fill", color: `${color}1f`, borderColor: color, borderSize: 1 } },
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size: 1.3, style: "dashed" } },
        ...buildArrowHeadFigures(p1, p2, "end", color, 1.3),
        { type: "text", attrs: { x: midX, y: labelY, text: tag, align: "center" }, styles: { style: "fill", color: getContrastTextColor(color), size: 11, backgroundColor: color, paddingLeft: 6, paddingRight: 6, paddingTop: 3, paddingBottom: 3, borderRadius: 4 } },
      ];
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const v1 = Number(overlay.points?.[0]?.value ?? 0);
      const v2 = Number(overlay.points?.[1]?.value ?? 0);
      const customColor = (overlay.styles as any)?.line?.color;
      const color = customColor && customColor !== "#7c3aed" ? customColor : v2 >= v1 ? "#22c55e" : "#ef4444";
      const extObj = typeof overlay.extendData === "object" && overlay.extendData ? (overlay.extendData as { symbol?: string }) : {};
      const out: any[] = [];
      const b1 = buildYAxisPriceBadge({ y: coordinates[0].y, price: v1, color, symbol: extObj.symbol, chart, bounding, yAxis });
      const b2 = buildYAxisPriceBadge({ y: coordinates[1].y, price: v2, color, symbol: extObj.symbol, chart, bounding, yAxis });
      if (b1) out.push(b1);
      if (b2) out.push(b2);
      return out;
    },
    createXAxisFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const v1 = Number(overlay.points?.[0]?.value ?? 0);
      const v2 = Number(overlay.points?.[1]?.value ?? 0);
      const customColor = (overlay.styles as any)?.line?.color;
      const color = customColor && customColor !== "#7c3aed" ? customColor : v2 >= v1 ? "#22c55e" : "#ef4444";
      const out: any[] = [];
      coordinates.slice(0, 2).forEach((c, idx) => {
        const ts = Number(overlay.points?.[idx]?.timestamp ?? 0);
        const b = buildXAxisDateBadge({ x: c.x, timestamp: ts, color, chart, bounding });
        if (b) out.push(b);
      });
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxBarsPattern",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const x = Math.min(p1.x, p2.x);
      const y = Math.min(p1.y, p2.y);
      const w = Math.max(12, Math.abs(p2.x - p1.x));
      const h = Math.max(12, Math.abs(p2.y - p1.y));
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string } } | undefined)?.line;
      const color = ls?.color || "#7c3aed";
      const borderSize = ls?.size || 1;
      const borderStyle = ls?.style === "dashed" ? "dashed" : "solid";
      const v1 = overlay.points[0]?.value ?? 0;
      const v2 = overlay.points[1]?.value ?? 0;
      const pct = v1 > 0 ? ((v2 - v1) / v1) * 100 : 0;
      const dirColor = pct >= 0 ? "#22c55e" : "#ef4444";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        bars?: Array<{ openTime: number; open: number; high: number; low: number; close: number }>;
      };
      const chartBars = (ext.bars && ext.bars.length ? ext.bars : (chart?.getDataList?.() ?? [])) as Array<{
        openTime?: number;
        timestamp?: number;
        open: number;
        high: number;
        low: number;
        close: number;
      }>;
      const tLo = Math.min(Number(overlay.points[0]?.timestamp ?? 0), Number(overlay.points[1]?.timestamp ?? 0));
      const tHi = Math.max(Number(overlay.points[0]?.timestamp ?? 0), Number(overlay.points[1]?.timestamp ?? 0));
      const matched = chartBars.filter((b) => {
        const ts = b.openTime ?? b.timestamp ?? 0;
        return ts >= tLo && ts <= tHi;
      });
      const figs: any[] = [
        {
          type: "rect",
          attrs: { x, y, width: w, height: h },
          styles: { style: "stroke_fill", color: `${dirColor}14`, borderColor: color !== "#7c3aed" ? color : dirColor, borderSize, borderStyle },
        },
      ];
      if (matched.length >= 2) {
        const sliced = matched.slice(-60);
        const hi = Math.max(...sliced.map((b) => b.high));
        const lo = Math.min(...sliced.map((b) => b.low));
        const span = Math.max(1e-9, hi - lo);
        const slot = w / sliced.length;
        const candleW = Math.max(2, slot * 0.65);
        sliced.forEach((b, idx) => {
          const cx = x + slot * idx + slot * 0.5;
          const isUp = b.close >= b.open;
          const cCol = isUp ? "rgba(34, 197, 94, 0.78)" : "rgba(239, 68, 68, 0.78)";
          const yHigh = y + ((hi - b.high) / span) * h;
          const yLow = y + ((hi - b.low) / span) * h;
          const yOpen = y + ((hi - b.open) / span) * h;
          const yClose = y + ((hi - b.close) / span) * h;
          figs.push({ type: "line", ignoreEvent: true, attrs: { coordinates: [{ x: cx, y: yHigh }, { x: cx, y: yLow }] }, styles: { color: cCol, size: 1 } });
          figs.push({
            type: "rect",
            ignoreEvent: true,
            attrs: { x: cx - candleW / 2, y: Math.min(yOpen, yClose), width: candleW, height: Math.max(1.5, Math.abs(yClose - yOpen)) },
            styles: { style: "fill", color: cCol },
          });
        });
      } else {
        figs.push({
          type: "line",
          attrs: { coordinates: [p1, { x: p1.x + w * 0.35, y: p1.y + (p2.y - p1.y) * 0.45 }, { x: p1.x + w * 0.65, y: p1.y + (p2.y - p1.y) * 0.2 }, p2] },
          styles: { color: dirColor, size: Math.max(1.5, borderSize), style: borderStyle },
        });
      }
      figs.push({
        type: "text",
        attrs: { x: x + 6, y: y + 6, text: `Bars (${matched.length}) ${pct >= 0 ? "+" : ""}${pct.toFixed(1)}%` },
        styles: { style: "fill", color: "#fff", size: 10, backgroundColor: dirColor, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 3 },
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxTextBadge",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const lineStyle = (overlay.styles as { line?: { color?: string } } | undefined)?.line;
      const color = lineStyle?.color || "#7c3aed";
      const raw = typeof overlay.extendData === "string" ? overlay.extendData : "";
      const text = raw.trim() || "Note";
      return [
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: coordinates[0].x + 8, y: coordinates[0].y - 8, text },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            backgroundColor: color,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxCallout",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const p1 = coordinates[0];
      const p2 = coordinates[1] ?? { x: p1.x + 28, y: p1.y - 28 };
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const text =
        (typeof overlay.extendData === "string" && overlay.extendData.trim()) || "Callout";
      return [
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size: 1.5 } },
        { type: "circle", attrs: { x: p1.x, y: p1.y, r: 3 }, styles: { style: "fill", color } },
        {
          type: "text",
          attrs: { x: p2.x, y: p2.y - 8, text },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 11,
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 3,
            paddingBottom: 3,
            borderRadius: 4,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxInfoLine",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: true,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] } } | undefined)?.line;
      const color = ls?.color || "#3b82f6";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        arrowHead?: "none" | "end" | "both";
        showStats?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const figs: any[] = [
        {
          type: "line",
          attrs: { coordinates: [p1, p2] },
          styles: { color: "rgba(255,255,255,0.004)", size: Math.max(16, size + 12), style: "solid" },
        },
        ...(ext.isSelected
          ? [
              {
                type: "line",
                ignoreEvent: true,
                attrs: { coordinates: [p1, p2] },
                styles: { color: "rgba(139, 92, 246, 0.35)", size: Math.max(6, size + 4), style: "solid" },
              },
              {
                type: "circle",
                ignoreEvent: true,
                attrs: { x: p1.x, y: p1.y, r: 5 },
                styles: { style: "stroke_fill", color: "#ffffff", borderColor: "#8b5cf6", borderSize: 2 },
              },
              {
                type: "circle",
                ignoreEvent: true,
                attrs: { x: p2.x, y: p2.y, r: 5 },
                styles: { style: "stroke_fill", color: "#ffffff", borderColor: "#8b5cf6", borderSize: 2 },
              },
            ]
          : []),
        { type: "line", attrs: { coordinates: [p1, p2] }, styles: { color, size: ext.isSelected ? Math.max(2, size + 0.5) : size, style, dashedValue } },
        ...buildArrowHeadFigures(p1, p2, ext.arrowHead, color, size),
        buildLineMidHandle(p1, p2, color, Boolean(ext.isSelected || ext.isHovered)),
      ];
      if (ext.showStats !== false) {
        const stats = computeTrendlineStats({
          p1Px: p1,
          p2Px: p2,
          v1: Number(overlay.points?.[0]?.value ?? 0),
          v2: Number(overlay.points?.[1]?.value ?? 0),
          ts1: Number(overlay.points?.[0]?.timestamp ?? 0),
          ts2: Number(overlay.points?.[1]?.timestamp ?? 0),
          dataIndex1: overlay.points?.[0]?.dataIndex,
          dataIndex2: overlay.points?.[1]?.dataIndex,
          chart,
          symbol: ext.symbol,
        });
        const fullText = `${stats.startPriceText} → ${stats.endPriceText} · ${stats.badgeText}`;
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 - 14, text: fullText, align: "center" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: buildLiveLineAxisYFigures,
    createXAxisFigures: buildLiveLineAxisXFigures,
  });

  kc.registerOverlay({
    name: "mxParallelChannel",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay }) => {
      if (coordinates.length < 2) return [];
      const ls = (overlay.styles as { line?: { color?: string; size?: number; style?: string; dashedValue?: number[] }; polygon?: { color?: string } } | undefined)?.line;
      const polyStyle = (overlay.styles as { polygon?: { color?: string } } | undefined)?.polygon;
      const color = ls?.color || "#7c3aed";
      const size = ls?.size || 1.5;
      const style = ls?.style === "dashed" ? "dashed" : "solid";
      const dashedValue = ls?.dashedValue ?? [6, 4];
      if (coordinates.length === 2) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size, style, dashedValue } }];
      }
      const [p0, p1, p2] = coordinates;
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        showMidline?: boolean;
        showStats?: boolean;
        extendLeft?: boolean;
        extendRight?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const dx = p1.x - p0.x;
      const dy = p1.y - p0.y;
      const slope = Math.abs(dx) > 1e-6 ? dy / dx : 0;
      const offsetY = p2.y - (p0.y + slope * (p2.x - p0.x));
      let sx0 = p0.x;
      let sy0 = p0.y;
      let sx1 = p1.x;
      let sy1 = p1.y;
      if (ext.extendLeft && Math.abs(dx) > 1e-6) {
        const leftX = p0.x <= p1.x ? 0 : bounding.width;
        if (p0.x <= p1.x) {
          sy0 = p0.y + slope * (leftX - p0.x);
          sx0 = leftX;
        } else {
          sy1 = p1.y + slope * (leftX - p1.x);
          sx1 = leftX;
        }
      }
      if (ext.extendRight && Math.abs(dx) > 1e-6) {
        const rightX = p0.x <= p1.x ? bounding.width : 0;
        if (p0.x <= p1.x) {
          sy1 = p1.y + slope * (rightX - p1.x);
          sx1 = rightX;
        } else {
          sy0 = p0.y + slope * (rightX - p0.x);
          sx0 = rightX;
        }
      }
      const topA = { x: sx0, y: sy0 };
      const topB = { x: sx1, y: sy1 };
      const botA = { x: sx0, y: sy0 + offsetY };
      const botB = { x: sx1, y: sy1 + offsetY };
      const midA = { x: sx0, y: sy0 + offsetY / 2 };
      const midB = { x: sx1, y: sy1 + offsetY / 2 };
      const figs: any[] = [
        {
          type: "polygon",
          attrs: { coordinates: [topA, topB, botB, botA] },
          styles: { style: "fill", color: polyStyle?.color || `${color}1f` },
        },
        { type: "line", attrs: { coordinates: [topA, topB] }, styles: { color, size, style, dashedValue } },
        { type: "line", attrs: { coordinates: [botA, botB] }, styles: { color, size, style, dashedValue } },
      ];
      if (ext.showMidline !== false) {
        figs.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [midA, midB] },
          styles: { color, size: 1, style: "dashed", dashedValue: [5, 4] },
        });
      }
      figs.push(buildLineMidHandle(p0, p1, color, Boolean(ext.isSelected || ext.isHovered)));
      if ((ext.showStats || ext.isSelected || ext.isHovered) && overlay.points?.length >= 3) {
        const v0 = Number(overlay.points[0]?.value ?? 0);
        const v1 = Number(overlay.points[1]?.value ?? 0);
        const v2 = Number(overlay.points[2]?.value ?? 0);
        const t0 = Number(overlay.points[0]?.timestamp ?? 0);
        const t1 = Number(overlay.points[1]?.timestamp ?? 0);
        const t2 = Number(overlay.points[2]?.timestamp ?? 0);
        const valSlope = t1 !== t0 ? (v1 - v0) / (t1 - t0) : 0;
        const projAtT2 = v0 + valSlope * (t2 - t0);
        const widthDiff = Math.abs(v2 - projAtT2);
        const widthPct = projAtT2 !== 0 ? (widthDiff / Math.abs(projAtT2)) * 100 : 0;
        const badgeTxt = `Width ${formatDrawingPrice(widthDiff, ext.symbol, chart?.getSymbol?.()?.pricePrecision)} (${widthPct.toFixed(2)}%)`;
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: (midA.x + midB.x) / 2, y: (midA.y + midB.y) / 2 - 12, text: badgeTxt, align: "center" },
          styles: {
            style: "fill",
            color: getContrastTextColor(color),
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        });
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 3 || !isYAxisBadgeEnabled(overlay) || !yAxis) return [];
      const [p0, p1, p2] = coordinates;
      const dx = p1.x - p0.x;
      const slope = Math.abs(dx) > 1e-6 ? (p1.y - p0.y) / dx : 0;
      const offsetY = p2.y - (p0.y + slope * (p2.x - p0.x));
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const v2 = Number(overlay.points?.[2]?.value ?? 0);
      const t0 = Number(overlay.points?.[0]?.timestamp ?? 0);
      const t1 = Number(overlay.points?.[1]?.timestamp ?? 0);
      const t2 = Number(overlay.points?.[2]?.timestamp ?? 0);
      const valSlope = t1 !== t0 ? (v1 - v0) / (t1 - t0) : 0;
      const valOffset = v2 - (v0 + valSlope * (t2 - t0));
      const endYTop = p1.y;
      const endYBot = p1.y + offsetY;
      const endValTop = v1;
      const endValBot = v1 + valOffset;
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const out: any[] = [];
      const b1 = buildYAxisPriceBadge({ y: endYTop, price: endValTop, color, symbol: ext.symbol, chart, bounding, yAxis });
      const b2 = buildYAxisPriceBadge({ y: endYBot, price: endValBot, color, symbol: ext.symbol, chart, bounding, yAxis });
      if (b1) out.push(b1);
      if (b2 && Math.abs(endYBot - endYTop) > 8) out.push(b2);
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxRegressionChannel",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const ls = (overlay.styles as { line?: { color?: string; size?: number } } | undefined)?.line;
      const color = ls?.color || "#06b6d4";
      const pts = overlay.points ?? [];
      const ext = (overlay.extendData && typeof overlay.extendData === "object" ? overlay.extendData : {}) as {
        bars?: Array<{ time: number; close: number }>;
        showMidline?: boolean;
        showStats?: boolean;
        extendLeft?: boolean;
        extendRight?: boolean;
        symbol?: string;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const extBars = Array.isArray(ext.bars) ? ext.bars : [];

      let midStartY = p1.y;
      let midEndY = p2.y;
      let bandPx = Math.max(16, Math.abs(p2.y - p1.y) * 0.35);
      let widthVal = 0;
      let midEndPrice = Number(pts[1]?.value ?? 0);

      if (extBars.length >= 3 && pts.length >= 2) {
        const tA = Number(pts[0].timestamp ?? 0);
        const tB = Number(pts[1].timestamp ?? 0);
        const tMin = Math.min(tA, tB);
        const tMax = Math.max(tA, tB);
        const spanBars = extBars.filter((b) => b.time >= tMin && b.time <= tMax);
        const v0 = Number(pts[0].value ?? 0);
        const v1 = Number(pts[1].value ?? 0);
        if (spanBars.length >= 3 && Math.abs(v1 - v0) > 1e-9) {
          const m = spanBars.length;
          let sumX = 0;
          let sumY = 0;
          let sumXX = 0;
          let sumXY = 0;
          for (let i = 0; i < m; i++) {
            const y = spanBars[i].close;
            sumX += i;
            sumY += y;
            sumXX += i * i;
            sumXY += i * y;
          }
          const denom = m * sumXX - sumX * sumX;
          if (Math.abs(denom) > 1e-9) {
            const slope = (m * sumXY - sumX * sumY) / denom;
            const intercept = (sumY - slope * sumX) / m;
            let sse = 0;
            for (let i = 0; i < m; i++) {
              const resid = spanBars[i].close - (intercept + slope * i);
              sse += resid * resid;
            }
            const sigma = Math.sqrt(sse / m);
            const leftPrice = intercept;
            const rightPrice = intercept + slope * (m - 1);
            const isLeftFirst = p1.x <= p2.x;
            const startPrice = isLeftFirst ? leftPrice : rightPrice;
            const endPrice = isLeftFirst ? rightPrice : leftPrice;
            midEndPrice = endPrice;
            widthVal = 4 * sigma;
            const toY = (price: number) =>
              yAxis ? yAxis.convertToPixel(price) : p1.y + ((price - v0) * (p2.y - p1.y)) / (v1 - v0);
            midStartY = toY(startPrice);
            midEndY = toY(endPrice);
            bandPx = Math.max(6, Math.abs(toY(endPrice + 2 * sigma) - midEndY));
          }
        }
      }

      const dx = p2.x - p1.x;
      const midSlope = Math.abs(dx) > 1e-6 ? (midEndY - midStartY) / dx : 0;
      let sx1 = p1.x;
      let sy1 = midStartY;
      let sx2 = p2.x;
      let sy2 = midEndY;
      if (ext.extendLeft && Math.abs(dx) > 1e-6) {
        const lx = p1.x <= p2.x ? 0 : bounding.width;
        if (p1.x <= p2.x) { sy1 = midStartY + midSlope * (lx - p1.x); sx1 = lx; }
        else { sy2 = midEndY + midSlope * (lx - p2.x); sx2 = lx; }
      }
      if (ext.extendRight && Math.abs(dx) > 1e-6) {
        const rx = p1.x <= p2.x ? bounding.width : 0;
        if (p1.x <= p2.x) { sy2 = midEndY + midSlope * (rx - p2.x); sx2 = rx; }
        else { sy1 = midStartY + midSlope * (rx - p1.x); sx1 = rx; }
      }

      const figs: any[] = [
        {
          type: "polygon",
          attrs: {
            coordinates: [
              { x: sx1, y: sy1 - bandPx },
              { x: sx2, y: sy2 - bandPx },
              { x: sx2, y: sy2 + bandPx },
              { x: sx1, y: sy1 + bandPx },
            ],
          },
          styles: { style: "fill", color: `${color}1f` },
        },
        { type: "line", attrs: { coordinates: [{ x: sx1, y: sy1 - bandPx }, { x: sx2, y: sy2 - bandPx }] }, styles: { color, size: 1 } },
        { type: "line", attrs: { coordinates: [{ x: sx1, y: sy1 + bandPx }, { x: sx2, y: sy2 + bandPx }] }, styles: { color, size: 1 } },
      ];
      if (ext.showMidline !== false) {
        figs.push({
          type: "line",
          attrs: { coordinates: [{ x: sx1, y: sy1 }, { x: sx2, y: sy2 }] },
          styles: { color, size: 1.5, style: "dashed" },
        });
      }
      figs.push(buildLineMidHandle(p1, p2, color, Boolean(ext.isSelected || ext.isHovered)));
      if ((ext.showStats || ext.isSelected || ext.isHovered) && widthVal > 0 && midEndPrice > 0) {
        const pct = (widthVal / midEndPrice) * 100;
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: (p1.x + p2.x) / 2, y: (midStartY + midEndY) / 2 - 12, text: `±2σ ${formatDrawingPrice(widthVal, ext.symbol, chart?.getSymbol?.()?.pricePrecision)} (${pct.toFixed(2)}%)`, align: "center" },
          styles: { style: "fill", color: getContrastTextColor(color), size: 10, weight: "bold", backgroundColor: color, paddingLeft: 5, paddingRight: 5, paddingTop: 2, paddingBottom: 2, borderRadius: 3 },
        });
      }
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 2 || !isYAxisBadgeEnabled(overlay)) return [];
      const [p1, p2] = coordinates;
      const v0 = Number(overlay.points?.[0]?.value ?? 0);
      const v1 = Number(overlay.points?.[1]?.value ?? 0);
      const color = (overlay.styles as any)?.line?.color || "#06b6d4";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const out: any[] = [];
      const b1 = buildYAxisPriceBadge({ y: p1.y, price: v0, color, symbol: ext.symbol, chart, bounding, yAxis });
      const b2 = buildYAxisPriceBadge({ y: p2.y, price: v1, color, symbol: ext.symbol, chart, bounding, yAxis });
      if (b1) out.push(b1);
      if (b2 && Math.abs(p2.y - p1.y) > 8) out.push(b2);
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxDisjointChannel",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#a855f7";
      if (coordinates.length === 2) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size: 1.5 } }];
      }
      const [p0, p1, p2] = coordinates;
      const dx = p1.x - p0.x;
      const p3 = coordinates[3] ?? { x: p2.x + dx, y: p2.y + (p1.y - p0.y) * 0.6 };
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        showMidline?: boolean;
        isSelected?: boolean;
        isHovered?: boolean;
      };
      const figs: any[] = [
        {
          type: "polygon",
          attrs: { coordinates: [p0, p1, p3, p2] },
          styles: { style: "fill", color: `${color}1c` },
        },
        { type: "line", attrs: { coordinates: [p0, p1] }, styles: { color, size: 1.5 } },
        { type: "line", attrs: { coordinates: [p2, p3] }, styles: { color, size: 1.5 } },
      ];
      if (ext.showMidline) {
        figs.push({
          type: "line",
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x: (p0.x + p2.x) / 2, y: (p0.y + p2.y) / 2 },
              { x: (p1.x + p3.x) / 2, y: (p1.y + p3.y) / 2 },
            ],
          },
          styles: { color, size: 1, style: "dashed", dashedValue: [5, 4] },
        });
      }
      figs.push(buildLineMidHandle(p0, p1, color, Boolean(ext.isSelected || ext.isHovered)));
      return figs;
    },
    createYAxisFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
      if (coordinates.length < 3 || !isYAxisBadgeEnabled(overlay)) return [];
      const v1 = Number(overlay.points?.[1]?.value);
      const v3 = Number(overlay.points?.[3]?.value ?? overlay.points?.[2]?.value);
      const color = (overlay.styles as any)?.line?.color || "#a855f7";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as { symbol?: string };
      const out: any[] = [];
      if (Number.isFinite(v1)) {
        const b1 = buildYAxisPriceBadge({ y: coordinates[1].y, price: v1, color, symbol: ext.symbol, chart, bounding, yAxis });
        if (b1) out.push(b1);
      }
      const pEnd = coordinates[3] ?? coordinates[2];
      if (pEnd && Number.isFinite(v3)) {
        const b2 = buildYAxisPriceBadge({ y: pEnd.y, price: v3, color, symbol: ext.symbol, chart, bounding, yAxis });
        if (b2 && Math.abs(pEnd.y - coordinates[1].y) > 8) out.push(b2);
      }
      return out;
    },
  });

  kc.registerOverlay({
    name: "mxEllipse",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const cx = (p1.x + p2.x) / 2;
      const cy = (p1.y + p2.y) / 2;
      const rx = Math.max(6, Math.abs(p2.x - p1.x) / 2);
      const ry = Math.max(6, Math.abs(p2.y - p1.y) / 2);
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= 36; i++) {
        const th = (i / 36) * Math.PI * 2;
        pts.push({ x: cx + Math.cos(th) * rx, y: cy + Math.sin(th) * ry });
      }
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      return [
        {
          type: "polygon",
          attrs: { coordinates: pts },
          styles: { style: "stroke_fill", color: `${color}22`, borderColor: color, borderSize: 1.5 },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxArc",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#f59e0b";
      if (coordinates.length === 2) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size: 1.5, style: "dashed" } }];
      }
      const [p0, p1, p2] = coordinates;
      const pts: Array<{ x: number; y: number }> = [];
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const inv = 1 - t;
        pts.push({
          x: inv * inv * p0.x + 2 * inv * t * p2.x + t * t * p1.x,
          y: inv * inv * p0.y + 2 * inv * t * p2.y + t * t * p1.y,
        });
      }
      return [{ type: "line", attrs: { coordinates: pts }, styles: { color, size: 2 } }];
    },
  });

  kc.registerOverlay({
    name: "mxABCD",
    totalStep: 5,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#06b6d4";
      const labels = ["A", "B", "C", "D"];
      const figs: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size: 2 } }];
      coordinates.forEach((c, idx) => {
        figs.push({
          type: "text",
          attrs: { x: c.x - 4, y: c.y - 12, text: labels[idx] ?? "" },
          styles: { style: "fill", color, size: 11, backgroundColor: "transparent" },
        });
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxHeadShoulders",
    totalStep: 7,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#ef4444";
      const labels = ["Base", "LS", "NL1", "Head", "NL2", "RS"];
      const figs: any[] = [{ type: "line", attrs: { coordinates }, styles: { color, size: 2 } }];
      if (coordinates.length >= 5) {
        figs.push({
          type: "line",
          attrs: { coordinates: [coordinates[2], coordinates[4]] },
          styles: { color: "#f59e0b", size: 1.5, style: "dashed" },
        });
      }
      coordinates.forEach((c, idx) => {
        if (!labels[idx]) return;
        figs.push({
          type: "text",
          attrs: { x: c.x, y: c.y - 12, text: labels[idx], align: "center" },
          styles: { style: "fill", color, size: 10, backgroundColor: "transparent" },
        });
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxHighlighter",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const lineStyle = (overlay.styles as any)?.line;
      const color = lineStyle?.color || "#f59e0b";
      const size = Math.max(8, (lineStyle?.size || 2) * 5);
      return [
        {
          type: "line",
          attrs: { coordinates },
          styles: { color: `${color}66`, size },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxGhostFeed",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, coordinates, overlay, yAxis }) => {
      if (coordinates.length < 2) return [];
      const [p1, p2] = coordinates;
      const steps = 12;
      const dx = (p2.x - p1.x) / steps;
      const v1 = Number(overlay.points[0]?.value ?? 0);
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        ghostSeed?: number;
      };
      const dataList = (chart?.getDataList?.() ?? []) as Array<{ high: number; low: number; close: number }>;
      const tail = dataList.slice(-15);
      let atrPx = Math.max(8, Math.abs(p2.y - p1.y) * 0.14);
      if (tail.length >= 2 && yAxis && v1 > 0) {
        let trSum = 0;
        for (let i = 1; i < tail.length; i++) {
          const prevC = tail[i - 1].close;
          const b = tail[i];
          trSum += Math.max(b.high - b.low, Math.abs(b.high - prevC), Math.abs(b.low - prevC));
        }
        const atr = trSum / (tail.length - 1);
        const pxSpan = Math.abs(yAxis.convertToPixel(v1 + atr) - yAxis.convertToPixel(v1));
        if (Number.isFinite(pxSpan) && pxSpan > 2) atrPx = pxSpan * 0.85;
      }
      const idStr = String(overlay.id || "ghost");
      let hash = (ext.ghostSeed ?? 0) * 131 + 17;
      for (let i = 0; i < idStr.length; i++) hash = (hash * 31 + idStr.charCodeAt(i)) >>> 0;
      const color = (overlay.styles as any)?.line?.color || "#a855f7";
      const figs: any[] = [];
      let prevY = p1.y;
      for (let i = 0; i < steps; i++) {
        hash = (hash * 1664525 + 1013904223) >>> 0;
        const r1 = (hash % 1000) / 1000;
        hash = (hash * 1664525 + 1013904223) >>> 0;
        const r2 = (hash % 1000) / 1000;
        const tTarget = (i + 1) / steps;
        const anchorY = p1.y + (p2.y - p1.y) * tTarget;
        const nextY = i === steps - 1 ? p2.y : anchorY + (r1 - 0.5) * atrPx * 1.1;
        const cx = p1.x + dx * (i + 0.5);
        const top = Math.min(prevY, nextY);
        const bodyH = Math.max(3, Math.abs(nextY - prevY));
        const wickTop = top - r2 * atrPx * 0.45;
        const wickBot = top + bodyH + (1 - r2) * atrPx * 0.45;
        const isBull = nextY <= prevY;
        const barCol = isBull ? color : `${color}b0`;
        figs.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: cx, y: wickTop }, { x: cx, y: wickBot }] },
          styles: { color: `${color}aa`, size: 1 },
        });
        figs.push({
          type: "rect",
          ignoreEvent: true,
          attrs: { x: cx - Math.max(2, Math.abs(dx) * 0.32), y: top, width: Math.max(4, Math.abs(dx) * 0.64), height: bodyH },
          styles: { style: "stroke_fill", color: isBull ? `${color}55` : `${color}22`, borderColor: barCol, borderSize: 1 },
        });
        prevY = nextY;
      }
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxScriptMarker",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const ext = (overlay.extendData ?? {}) as {
        symbol?: string;
        color?: string;
        position?: "above" | "below";
      };
      const color = ext.color || "#3b82f6";
      const isBelow = ext.position === "below";
      const text = ext.symbol || "▲";
      return [
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: coordinates[0].x,
            y: isBelow ? coordinates[0].y + 14 : coordinates[0].y - 14,
            text,
            align: "center",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color,
            size: 12,
            backgroundColor: "transparent",
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxToolAnchor",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const ext = (overlay.extendData ?? {}) as { label?: string; color?: string };
      const col = ext.color || "#f59e0b";
      const lbl = (ext.label || "P").trim();
      const { x, y } = coordinates[0];
      return [
        {
          type: "circle",
          attrs: { x, y, r: 5.5 },
          styles: { style: "stroke_fill", color: col, borderColor: "#ffffff", borderSize: 1.5 },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x, y: y - 12, text: lbl, align: "center", baseline: "bottom" },
          styles: {
            style: "fill",
            color: "#ffffff",
            backgroundColor: col,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
            size: 10,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxOrderLine",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ coordinates, bounding, overlay }) => {
      if (coordinates.length < 1) return [];
      const y = coordinates[0].y;
      const ext = (overlay.extendData ?? {}) as {
        label?: string;
        color?: string;
        dashed?: boolean;
      };
      const color = ext.color || "#3b82f6";
      const label = ext.label || "";
      const figures: any[] = [
        {
          type: "line",
          attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
          styles: {
            style: ext.dashed === false ? "solid" : "dashed",
            color,
            size: 1.5,
            dashedValue: [5, 4],
          },
        },
      ];
      if (label) {
        figures.push({
          type: "text",
          attrs: {
            x: Math.max(8, bounding.width - 12),
            y: y - 10,
            text: label,
            align: "right",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "mxAnchoredVwap",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (coordinates.length < 1 || !chart || !xAxis || !yAxis) return [];
      const dataList = chart.getDataList?.() ?? [];
      const anchorTs = Number(overlay.points?.[0]?.timestamp ?? 0);
      const color = (overlay.styles as any)?.line?.color || "#06b6d4";
      const ext = (typeof overlay.extendData === "object" && overlay.extendData ? overlay.extendData : {}) as {
        vwapSource?: "hlc3" | "close" | "hl2" | "ohlc4";
        vwapBands?: number;
      };
      const source = ext.vwapSource ?? "hlc3";
      const bandsCount = Math.max(0, Math.min(3, Number(ext.vwapBands ?? 1)));
      if (!dataList.length || !anchorTs) {
        return [
          {
            type: "circle",
            attrs: { x: coordinates[0].x, y: coordinates[0].y, r: 5 },
            styles: { style: "fill", color },
          },
        ];
      }
      let startIdx = dataList.findIndex((b) => b.timestamp >= anchorTs);
      if (startIdx < 0) startIdx = dataList.length - 1;
      const mainLine: Array<{ x: number; y: number }> = [];
      const upperBands: Array<Array<{ x: number; y: number }>> = [[], [], []];
      const lowerBands: Array<Array<{ x: number; y: number }>> = [[], [], []];
      let sumPv = 0;
      let sumPv2 = 0;
      let sumV = 0;
      let lastVwap = dataList[startIdx]?.close ?? 0;
      for (let i = startIdx; i < dataList.length; i++) {
        const b = dataList[i];
        const tp =
          source === "close"
            ? b.close
            : source === "hl2"
              ? (b.high + b.low) / 2
              : source === "ohlc4"
                ? (b.open + b.high + b.low + b.close) / 4
                : (b.high + b.low + b.close) / 3;
        const v = Math.max(1e-6, b.volume ?? 1);
        sumPv += tp * v;
        sumPv2 += tp * tp * v;
        sumV += v;
        const vwap = sumPv / sumV;
        lastVwap = vwap;
        const variance = Math.max(0, sumPv2 / sumV - vwap * vwap);
        const std = Math.sqrt(variance);
        const x = xAxis.convertToPixel(i);
        mainLine.push({ x, y: yAxis.convertToPixel(vwap) });
        for (let k = 0; k < bandsCount; k++) {
          const mult = k + 1;
          upperBands[k].push({ x, y: yAxis.convertToPixel(vwap + std * mult) });
          lowerBands[k].push({ x, y: yAxis.convertToPixel(vwap - std * mult) });
        }
      }
      const figs: any[] = [
        { type: "circle", attrs: { x: coordinates[0].x, y: coordinates[0].y, r: 4 }, styles: { style: "fill", color } },
      ];
      if (mainLine.length >= 2) {
        figs.push({ type: "line", attrs: { coordinates: mainLine }, styles: { color, size: 1.8 } });
        for (let k = 0; k < bandsCount; k++) {
          const alpha = k === 0 ? "88" : k === 1 ? "55" : "38";
          figs.push({ type: "line", attrs: { coordinates: upperBands[k] }, styles: { color: `${color}${alpha}`, size: 1, style: "dashed" } });
          figs.push({ type: "line", attrs: { coordinates: lowerBands[k] }, styles: { color: `${color}${alpha}`, size: 1, style: "dashed" } });
        }
        const tip = mainLine[mainLine.length - 1];
        figs.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: tip.x + 6, y: tip.y, text: `AVWAP ${formatAIPricePlain(lastVwap)}`, baseline: "middle" },
          styles: { style: "fill", color: "#fff", size: 10, backgroundColor: color, paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 3 },
        });
      }
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxFixedVp",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: true,
    createPointFigures: ({ chart, coordinates, overlay, xAxis, yAxis }) => {
      if (coordinates.length < 2 || !chart || !xAxis || !yAxis) return [];
      const dataList = chart.getDataList?.() ?? [];
      const tsA = Math.min(Number(overlay.points?.[0]?.timestamp ?? 0), Number(overlay.points?.[1]?.timestamp ?? 0));
      const tsB = Math.max(Number(overlay.points?.[0]?.timestamp ?? 0), Number(overlay.points?.[1]?.timestamp ?? 0));
      const slice = dataList.filter((b) => b.timestamp >= tsA && b.timestamp <= tsB);
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const minX = Math.min(coordinates[0].x, coordinates[1].x);
      const maxX = Math.max(coordinates[0].x, coordinates[1].x);
      const vp = computeVolumeProfileBins(slice, 28);
      if (!vp) {
        return [
          {
            type: "rect",
            attrs: {
              x: minX,
              y: Math.min(coordinates[0].y, coordinates[1].y),
              width: Math.max(4, maxX - minX),
              height: Math.max(4, Math.abs(coordinates[1].y - coordinates[0].y)),
            },
            styles: { style: "stroke", borderColor: color, borderSize: 1 },
          },
        ];
      }
      const maxBarW = Math.max(24, (maxX - minX) * 0.65);
      const figs: any[] = [];
      const yVah = yAxis.convertToPixel(vp.vah);
      const yVal = yAxis.convertToPixel(vp.val);
      figs.push({
        type: "rect",
        ignoreEvent: true,
        attrs: { x: minX, y: Math.min(yVah, yVal), width: Math.max(4, maxX - minX), height: Math.max(2, Math.abs(yVal - yVah)) },
        styles: { style: "fill", color: `${color}14` },
      });
      for (let i = 0; i < vp.bins.length; i++) {
        const v = vp.bins[i];
        const yTop = yAxis.convertToPixel(vp.lo + (i + 1) * vp.step);
        const yBot = yAxis.convertToPixel(vp.lo + i * vp.step);
        const barH = Math.max(2, Math.abs(yBot - yTop) - 1);
        const barW = (v / vp.maxBin) * maxBarW;
        const buyW = v > 0 ? (vp.buyBins[i] / v) * barW : barW * 0.5;
        const sellW = Math.max(0, barW - buyW);
        const topY = Math.min(yTop, yBot);
        if (i === vp.pocIdx) {
          figs.push({ type: "rect", attrs: { x: minX, y: topY, width: Math.max(2, barW), height: barH }, styles: { style: "fill", color: "rgba(245, 158, 11, 0.85)" } });
        } else {
          figs.push({ type: "rect", attrs: { x: minX, y: topY, width: Math.max(1, buyW), height: barH }, styles: { style: "fill", color: "rgba(34, 197, 94, 0.45)" } });
          figs.push({ type: "rect", attrs: { x: minX + buyW, y: topY, width: Math.max(1, sellW), height: barH }, styles: { style: "fill", color: "rgba(239, 68, 68, 0.42)" } });
        }
      }
      const pocY = yAxis.convertToPixel(vp.poc);
      figs.push({ type: "line", attrs: { coordinates: [{ x: minX, y: yVah }, { x: maxX, y: yVah }] }, styles: { color: "#38bdf8", size: 1, style: "dashed" } });
      figs.push({ type: "line", attrs: { coordinates: [{ x: minX, y: yVal }, { x: maxX, y: yVal }] }, styles: { color: "#38bdf8", size: 1, style: "dashed" } });
      figs.push({ type: "line", attrs: { coordinates: [{ x: minX, y: pocY }, { x: maxX, y: pocY }] }, styles: { color: "#f59e0b", size: 1.5, style: "dashed" } });
      figs.push({
        type: "text",
        ignoreEvent: true,
        attrs: { x: maxX + 4, y: pocY, text: `POC ${formatAIPricePlain(vp.poc)} | VA ${formatAIPricePlain(vp.val)}–${formatAIPricePlain(vp.vah)}`, baseline: "middle" },
        styles: { style: "fill", color: "#fff", size: 10, backgroundColor: "#b45309", paddingLeft: 4, paddingRight: 4, paddingTop: 2, paddingBottom: 2, borderRadius: 3 },
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxGannStar",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const [c, edge] = coordinates;
      const r = Math.max(24, Math.hypot(edge.x - c.x, edge.y - c.y));
      const color = (overlay.styles as any)?.line?.color || "#f59e0b";
      const figs: any[] = [
        { type: "circle", attrs: { x: c.x, y: c.y, r }, styles: { style: "stroke", borderColor: `${color}66`, borderSize: 1 } },
      ];
      for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4;
        figs.push({
          type: "line",
          attrs: { coordinates: [c, { x: c.x + Math.cos(ang) * r, y: c.y + Math.sin(ang) * r }] },
          styles: { color, size: k % 2 === 0 ? 1.3 : 1, style: k % 2 === 0 ? "solid" : "dashed" },
        });
      }
      const d = r * 0.7071;
      figs.push({
        type: "polygon",
        attrs: {
          coordinates: [
            { x: c.x, y: c.y - r },
            { x: c.x + d, y: c.y },
            { x: c.x, y: c.y + r },
            { x: c.x - d, y: c.y },
          ],
        },
        styles: { style: "stroke", borderColor: `${color}99`, borderSize: 1 },
      });
      return figs;
    },
  });

  kc.registerOverlay({
    name: "mxPolyline",
    totalStep: 6,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const size = (overlay.styles as any)?.line?.size || 1.8;
      return [{ type: "line", attrs: { coordinates }, styles: { color, size } }];
    },
  });

  kc.registerOverlay({
    name: "mxRotatedRect",
    totalStep: 4,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 2) return [];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      if (coordinates.length < 3) {
        return [{ type: "line", attrs: { coordinates }, styles: { color, size: 1.5 } }];
      }
      const [p0, p1, p2] = coordinates;
      const vx = p1.x - p0.x;
      const vy = p1.y - p0.y;
      const len = Math.max(1e-6, Math.hypot(vx, vy));
      const nx = -vy / len;
      const ny = vx / len;
      const proj = (p2.x - p0.x) * nx + (p2.y - p0.y) * ny;
      const ox = nx * proj;
      const oy = ny * proj;
      return [
        {
          type: "polygon",
          attrs: {
            coordinates: [
              p0,
              p1,
              { x: p1.x + ox, y: p1.y + oy },
              { x: p0.x + ox, y: p0.y + oy },
            ],
          },
          styles: { style: "stroke_fill", color: `${color}22`, borderColor: color, borderSize: 1.5 },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxPin",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const { x, y } = coordinates[0];
      const color = (overlay.styles as any)?.line?.color || "#ef4444";
      const label = typeof overlay.extendData === "string" && overlay.extendData.trim() ? overlay.extendData.trim() : "📍";
      return [
        { type: "line", attrs: { coordinates: [{ x, y }, { x, y: y - 16 }] }, styles: { color, size: 1.6 } },
        { type: "circle", attrs: { x, y: y - 20, r: 6 }, styles: { style: "fill", color } },
        ...(label !== "📍"
          ? [
              {
                type: "text",
                attrs: { x: x + 10, y: y - 20, text: label, align: "left", baseline: "middle" },
                styles: { style: "fill", color: "#ffffff", size: 10, backgroundColor: color, paddingLeft: 5, paddingRight: 5, paddingTop: 2, paddingBottom: 2, borderRadius: 4 },
              },
            ]
          : []),
      ];
    },
  });

  kc.registerOverlay({
    name: "mxEmoji",
    totalStep: 2,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const { x, y } = coordinates[0];
      const text = typeof overlay.extendData === "string" && overlay.extendData.trim() ? overlay.extendData.trim() : "🔥";
      return [
        {
          type: "text",
          attrs: { x, y, text, align: "center", baseline: "middle" },
          styles: { style: "fill", color: "#ffffff", size: 18, backgroundColor: "transparent" },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "mxTableNote",
    totalStep: 2,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const { x, y } = coordinates[0];
      const color = (overlay.styles as any)?.line?.color || "#3b82f6";
      const raw =
        typeof overlay.extendData === "string" && overlay.extendData.trim()
          ? overlay.extendData.trim()
          : "Setup | Bullish\nR:R | 1:3";
      const rows = raw.split(/\r?\n/).slice(0, 5);
      const w = 136;
      const rowH = 18;
      const figs: any[] = [
        {
          type: "rect",
          attrs: { x, y, width: w, height: rows.length * rowH + 6 },
          styles: { style: "stroke_fill", color: "rgba(15, 23, 42, 0.9)", borderColor: color, borderSize: 1.2 },
        },
      ];
      rows.forEach((r, idx) => {
        figs.push({
          type: "text",
          attrs: { x: x + 8, y: y + 12 + idx * rowH, text: r.slice(0, 22), align: "left", baseline: "middle" },
          styles: { style: "fill", color: "#f8fafc", size: 10, backgroundColor: "transparent" },
        });
      });
      return figs;
    },
  });

  const _mxImgCache = new Map<
    string,
    { img: HTMLImageElement; status: "loading" | "loaded" | "error" }
  >();

  const getCachedOverlayImage = (url: string) => {
    if (typeof Image === "undefined") return null;
    if (!/^(https?:\/\/|data:image\/)/i.test(url)) return null;
    const hit = _mxImgCache.get(url);
    if (hit) return hit;
    const img = new Image();
    img.crossOrigin = "anonymous";
    const rec: { img: HTMLImageElement; status: "loading" | "loaded" | "error" } = {
      img,
      status: "loading",
    };
    img.onload = () => {
      rec.status = img.naturalWidth > 0 ? "loaded" : "error";
    };
    img.onerror = () => {
      rec.status = "error";
    };
    img.src = url;
    _mxImgCache.set(url, rec);
    return rec;
  };

  if (typeof (kc as any).registerFigure === "function") {
    (kc as any).registerFigure({
      name: "mxImageBox",
      checkEventOn: (coordinate: { x: number; y: number }, attrs: any) => {
        if (!attrs) return false;
        return (
          coordinate.x >= attrs.x &&
          coordinate.x <= attrs.x + attrs.width &&
          coordinate.y >= attrs.y &&
          coordinate.y <= attrs.y + attrs.height
        );
      },
      draw: (ctx: CanvasRenderingContext2D, attrs: any, styles: any) => {
        const { x, y, width, height, url, caption } = attrs;
        const borderCol = styles?.borderColor || "#7c3aed";
        const entry = url ? getCachedOverlayImage(url) : null;
        ctx.save();
        ctx.beginPath();
        ctx.rect(x, y, width, height);
        ctx.fillStyle = "rgba(15, 23, 42, 0.88)";
        ctx.fill();
        if (entry && entry.status === "loaded" && entry.img.naturalWidth > 0) {
          ctx.clip();
          try {
            ctx.drawImage(entry.img, x, y, width, height);
          } catch {
            // ignore tainted/cross-origin fallback
          }
          ctx.restore();
          ctx.save();
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x, y, width, height);
        } else {
          ctx.strokeStyle = borderCol;
          ctx.lineWidth = 1.5;
          ctx.strokeRect(x, y, width, height);
          ctx.fillStyle = "#e2e8f0";
          ctx.font = '12px "IBM Plex Sans Arabic", Inter, sans-serif';
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(`🖼 ${caption}`, x + width / 2, y + height / 2);
        }
        ctx.restore();
      },
    });
  }

  kc.registerOverlay({
    name: "mxImage",
    totalStep: 3,
    needDefaultPointFigure: true,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ coordinates, overlay }) => {
      if (coordinates.length < 1) return [];
      const c0 = coordinates[0];
      const c1 = coordinates[1];
      const color = (overlay.styles as any)?.line?.color || "#7c3aed";
      const raw = typeof overlay.extendData === "string" && overlay.extendData.trim() ? overlay.extendData.trim() : "Chart Snapshot";
      const isUrl = /^(https?:\/\/|data:image\/)/i.test(raw);
      const caption = raw.replace(/^https?:\/\/.*\//, "").slice(0, 24) || "Image Overlay";
      const entry = isUrl ? getCachedOverlayImage(raw) : null;
      const w = c1
        ? Math.max(80, Math.abs(c1.x - c0.x))
        : entry?.status === "loaded"
          ? 180
          : 156;
      const h = c1
        ? Math.max(44, Math.abs(c1.y - c0.y))
        : entry?.status === "loaded" && entry.img.naturalWidth > 0
          ? Math.max(60, Math.min(220, Math.round(w * (entry.img.naturalHeight / entry.img.naturalWidth))))
          : 40;
      const x = c1 ? Math.min(c0.x, c1.x) : c0.x;
      const y = c1 ? Math.min(c0.y, c1.y) : c0.y;
      if (typeof (kc as any).registerFigure === "function") {
        return [
          {
            type: "mxImageBox",
            attrs: { x, y, width: w, height: h, url: isUrl ? raw : "", caption },
            styles: { borderColor: color },
          },
        ];
      }
      return [
        {
          type: "rect",
          attrs: { x, y, width: w, height: h },
          styles: { style: "stroke_fill", color: "rgba(15, 23, 42, 0.85)", borderColor: color, borderSize: 1.5 },
        },
        {
          type: "text",
          attrs: { x: x + w / 2, y: y + h / 2, text: `🖼 ${caption}`, align: "center", baseline: "middle" },
          styles: { style: "fill", color: "#e2e8f0", size: 12, backgroundColor: "transparent" },
        },
      ];
    },
  });

  // ── Phase 3B AI Overlays ─────────────────────────────────────────────────
  const tsToX = (chart: any, xAxis: any, ts: number): number => {
    const dataList = chart.getDataList?.() ?? [];
    const n = dataList.length;
    if (!n) return 0;
    const lastTs = dataList[n - 1].timestamp;
    const xLast = xAxis.convertToPixel(n - 1);
    if (ts <= lastTs) {
      let idx = 0;
      for (let i = 0; i < n; i++) {
        if (dataList[i].timestamp >= ts) {
          idx = i;
          break;
        }
      }
      return xAxis.convertToPixel(idx);
    }
    const xPrev = xAxis.convertToPixel(Math.max(0, n - 2));
    const barPx = Math.max(4, Math.abs(xLast - xPrev));
    const stepMs = n > 1 ? Math.max(60_000, lastTs - dataList[Math.max(0, n - 2)].timestamp) : 3_600_000;
    return xLast + ((ts - lastTs) / stepMs) * barPx;
  };

  kc.registerOverlay({
    name: "aiWyckoff",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        schematic?: string;
        phase?: string;
        direction?: "bullish" | "bearish";
        rangeLow?: number;
        rangeHigh?: number;
        creekOrIce?: number;
        timeStart?: number;
        timeEnd?: number;
        effortVsResultScore?: number;
        events?: Array<{ code: string; price: number; timestamp: number; kind: "bullish" | "bearish" | "neutral" }>;
        theme?: "dark" | "light";
      };
      if (ext.rangeLow == null || ext.rangeHigh == null || !ext.timeStart || !ext.timeEnd) return [];
      const isLight = ext.theme === "light";
      const bull = ext.direction !== "bearish";
      const color = bull ? (isLight ? "#059669" : "#10b981") : (isLight ? "#e11d48" : "#f43f5e");
      const x1 = tsToX(chart, xAxis, ext.timeStart);
      const x2 = Math.max(x1 + 40, tsToX(chart, xAxis, ext.timeEnd));
      const yTop = yAxis.convertToPixel(ext.rangeHigh);
      const yBot = yAxis.convertToPixel(ext.rangeLow);
      const figures: any[] = [
        {
          type: "rect",
          ignoreEvent: true,
          attrs: { x: x1, y: Math.min(yTop, yBot), width: x2 - x1, height: Math.max(12, Math.abs(yBot - yTop)) },
          styles: { style: "stroke_fill", color: `${color}12`, borderColor: `${color}aa`, borderSize: 1.4, borderStyle: "dashed", borderDashedValue: [5, 4] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: x1 + 8,
            y: Math.min(yTop, yBot) + 12,
            text: `WYCKOFF ${(ext.schematic || "range").toUpperCase()} · PHASE ${ext.phase || "B"} · E/R ${ext.effortVsResultScore ?? 0}%`,
            align: "left",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        },
      ];

      if (ext.creekOrIce != null) {
        const yCreek = yAxis.convertToPixel(ext.creekOrIce);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y: yCreek }, { x: x2, y: yCreek }] },
          styles: { color: "#f59e0b", size: 1.2, style: "dashed", dashedValue: [4, 3] },
        });
      }

      for (const ev of ext.events ?? []) {
        const ex = tsToX(chart, xAxis, ev.timestamp);
        const ey = yAxis.convertToPixel(ev.price);
        const evColor = ev.kind === "bullish" ? "#22c55e" : ev.kind === "bearish" ? "#ef4444" : "#f59e0b";
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: ex, y: ev.kind === "bearish" ? ey - 14 : ey + 14, text: ev.code, align: "center", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: evColor,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "aiChartPattern",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        name?: string;
        bias?: "bullish" | "bearish" | "neutral";
        confidence?: number;
        targetPrice?: number | null;
        targetTime?: number | null;
        necklinePrice?: number | null;
        points?: Array<{ label?: string; price: number; timestamp: number }>;
        upperTrendline?: [{ timestamp: number; price: number }, { timestamp: number; price: number }] | null;
        lowerTrendline?: [{ timestamp: number; price: number }, { timestamp: number; price: number }] | null;
        necklineLine?: [{ timestamp: number; price: number }, { timestamp: number; price: number }] | null;
        symbol?: string;
        theme?: "dark" | "light";
      };
      const isLight = ext.theme === "light";
      const color =
        ext.bias === "bullish"
          ? (isLight ? "#059669" : "#22c55e")
          : ext.bias === "bearish"
            ? (isLight ? "#e11d48" : "#ef4444")
            : "#38bdf8";

      const toPx = (pt: { timestamp: number; price: number }) => ({
        x: tsToX(chart, xAxis, pt.timestamp),
        y: yAxis.convertToPixel(pt.price),
      });

      const figures: any[] = [];
      const pts = ext.points ?? [];
      if (pts.length >= 2) {
        const coords = pts.map(toPx);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: coords },
          styles: { color, size: 2, style: "solid" },
        });
        pts.forEach((p, idx) => {
          if (!p.label) return;
          const c = coords[idx];
          figures.push({
            type: "text",
            ignoreEvent: true,
            attrs: { x: c.x, y: c.y - 10, text: p.label, align: "center", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: color,
              paddingLeft: 4,
              paddingRight: 4,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          });
        });
      }

      if (ext.upperTrendline) {
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: ext.upperTrendline.map(toPx) },
          styles: { color, size: 1.6, style: "solid" },
        });
      }
      if (ext.lowerTrendline) {
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: ext.lowerTrendline.map(toPx) },
          styles: { color, size: 1.6, style: "solid" },
        });
      }
      if (ext.necklineLine) {
        const nl = ext.necklineLine.map(toPx);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: nl },
          styles: { color: "#f59e0b", size: 1.5, style: "dashed", dashedValue: [5, 4] },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: (nl[0].x + nl[1].x) / 2,
            y: (nl[0].y + nl[1].y) / 2 - 12,
            text: `${ext.name || "Pattern"} · ${ext.confidence ?? 70}%`,
            align: "center",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 6,
            paddingRight: 6,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 4,
          },
        });
      }

      if (ext.targetPrice && ext.targetPrice > 0) {
        const dataList = chart.getDataList?.() ?? [];
        const lastTs = dataList[dataList.length - 1]?.timestamp ?? Date.now();
        const xStart = tsToX(chart, xAxis, lastTs);
        const xEnd = ext.targetTime ? tsToX(chart, xAxis, ext.targetTime) : xStart + 60;
        const yT = yAxis.convertToPixel(ext.targetPrice);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: xStart, y: yT }, { x: xEnd, y: yT }] },
          styles: { color: "#a855f7", size: 1.5, style: "dashed", dashedValue: [4, 4] },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: {
            x: xEnd,
            y: yT - 10,
            text: `TARGET ${formatAIPricePlain(ext.targetPrice, ext.symbol)}`,
            align: "right",
            baseline: "middle",
          },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "rgba(168, 85, 247, 0.92)",
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "aiLiquidity",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        equalLevels?: Array<{ kind: "EQH" | "EQL"; price: number; timeStart: number; timeEnd: number; swept: boolean }>;
        sweeps?: Array<{ kind: string; direction: "bullish" | "bearish"; wickExtreme: number; timestamp: number }>;
        equilibrium?: { eq50: number; zone: string; timeStart: number; timeEnd: number };
        symbol?: string;
        theme?: "dark" | "light";
      };
      const figures: any[] = [];

      if (ext.equilibrium) {
        const x1 = tsToX(chart, xAxis, ext.equilibrium.timeStart);
        const x2 = Math.max(x1 + 50, tsToX(chart, xAxis, ext.equilibrium.timeEnd));
        const yEq = yAxis.convertToPixel(ext.equilibrium.eq50);
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y: yEq }, { x: x2, y: yEq }] },
          styles: { color: "#a855f7", size: 1.4, style: "dashed", dashedValue: [6, 4] },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 6, y: yEq - 10, text: `50% EQ · ${formatAIPricePlain(ext.equilibrium.eq50, ext.symbol)}`, align: "right", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: "rgba(168, 85, 247, 0.9)",
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        });
      }

      for (const eq of ext.equalLevels ?? []) {
        const x1 = tsToX(chart, xAxis, eq.timeStart);
        const x2 = Math.max(x1 + 30, tsToX(chart, xAxis, eq.timeEnd));
        const y = yAxis.convertToPixel(eq.price);
        const color = eq.kind === "EQH" ? "#f59e0b" : "#06b6d4";
        figures.push({
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [{ x: x1, y }, { x: x2, y }] },
          styles: { color, size: 1.3, style: eq.swept ? "dashed" : "solid", dashedValue: [4, 3] },
        });
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x: x2 - 4, y: eq.kind === "EQH" ? y - 9 : y + 9, text: `${eq.kind}${eq.swept ? " (Swept)" : ""}`, align: "right", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 4,
            paddingRight: 4,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        });
      }

      for (const sw of ext.sweeps ?? []) {
        const x = tsToX(chart, xAxis, sw.timestamp);
        const y = yAxis.convertToPixel(sw.wickExtreme);
        const color = sw.direction === "bullish" ? "#22c55e" : "#ef4444";
        figures.push({
          type: "text",
          ignoreEvent: true,
          attrs: { x, y: sw.direction === "bullish" ? y + 12 : y - 12, text: `⚡ ${sw.kind}`, align: "center", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 1,
            paddingBottom: 1,
            borderRadius: 3,
          },
        });
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "aiDivergence",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        indicator?: string;
        kind?: "regular" | "hidden";
        direction?: "bullish" | "bearish";
        p1?: { price: number; oscValue: number; timestamp: number };
        p2?: { price: number; oscValue: number; timestamp: number };
      };
      if (!ext.p1 || !ext.p2) return [];
      const c1 = { x: tsToX(chart, xAxis, ext.p1.timestamp), y: yAxis.convertToPixel(ext.p1.price) };
      const c2 = { x: tsToX(chart, xAxis, ext.p2.timestamp), y: yAxis.convertToPixel(ext.p2.price) };
      const bull = ext.direction !== "bearish";
      const color = bull ? "#10b981" : "#f43f5e";
      const tag = `${ext.kind === "hidden" ? "HID" : "REG"} ${bull ? "BULL" : "BEAR"} ${ext.indicator || "RSI"}`;
      return [
        {
          type: "line",
          ignoreEvent: true,
          attrs: { coordinates: [c1, c2] },
          styles: { color, size: 2, style: ext.kind === "hidden" ? "dashed" : "solid", dashedValue: [5, 4] },
        },
        {
          type: "text",
          ignoreEvent: true,
          attrs: { x: c2.x, y: bull ? c2.y + 14 : c2.y - 14, text: tag, align: "center", baseline: "middle" },
          styles: {
            style: "fill",
            color: "#ffffff",
            size: 10,
            weight: "bold",
            family: '"IBM Plex Mono", ui-monospace, monospace',
            backgroundColor: color,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: 2,
            paddingBottom: 2,
            borderRadius: 3,
          },
        },
      ];
    },
  });

  kc.registerOverlay({
    name: "aiVolumeProfile",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, bounding, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        poc?: number;
        npocs?: number[];
        vah?: number;
        val?: number;
        vwap?: number;
        vwapUpper1?: number;
        vwapLower1?: number;
        bins?: Array<{ priceLow: number; priceHigh: number; volume: number; isValueArea: boolean; isPoc: boolean }>;
        timeStart?: number;
        timeEnd?: number;
        symbol?: string;
        theme?: "dark" | "light";
      };
      const bins = ext.bins ?? [];
      if (!bins.length || ext.poc == null || ext.vah == null || ext.val == null) return [];
      const x1 = ext.timeStart ? tsToX(chart, xAxis, ext.timeStart) : 0;
      const x2 = Math.max(bounding.width - 12, ext.timeEnd ? tsToX(chart, xAxis, ext.timeEnd) : bounding.width - 12);
      const maxBarW = Math.min(110, Math.max(48, (x2 - x1) * 0.25));
      const maxVol = Math.max(1e-9, ...bins.map((b) => b.volume));
      const figures: any[] = [];

      // Right-anchored VP histogram
      for (const bin of bins) {
        const yHi = yAxis.convertToPixel(bin.priceHigh);
        const yLo = yAxis.convertToPixel(bin.priceLow);
        const h = Math.max(2, Math.abs(yLo - yHi) - 1);
        const w = (bin.volume / maxVol) * maxBarW;
        figures.push({
          type: "rect",
          ignoreEvent: true,
          attrs: { x: x2 - w, y: Math.min(yHi, yLo), width: w, height: h },
          styles: {
            style: "fill",
            color: bin.isPoc
              ? "rgba(245, 158, 11, 0.72)"
              : bin.isValueArea
                ? "rgba(56, 189, 248, 0.32)"
                : "rgba(148, 163, 184, 0.16)",
          },
        });
      }

      const addLine = (price: number, label: string, color: string, dashed = false) => {
        const y = yAxis.convertToPixel(price);
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [{ x: x1, y }, { x: x2, y }] },
            styles: { color, size: dashed ? 1.2 : 1.7, style: dashed ? "dashed" : "solid", dashedValue: [5, 4] },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: { x: x2 - 6, y: y - 9, text: `${label} ${formatAIPricePlain(price, ext.symbol)}`, align: "right", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: color,
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          }
        );
      };

      addLine(ext.poc, "POC", "#f59e0b", false);
      addLine(ext.vah, "VAH", "#38bdf8", true);
      addLine(ext.val, "VAL", "#38bdf8", true);
      if (ext.vwap) addLine(ext.vwap, "VWAP", "#a855f7", false);
      for (const np of (ext.npocs ?? []).slice(0, 2)) {
        addLine(np, "nPOC", "#ec4899", true);
      }
      return figures;
    },
  });

  kc.registerOverlay({
    name: "aiGannCycles",
    totalStep: 3,
    needDefaultPointFigure: false,
    needDefaultXAxisFigure: false,
    needDefaultYAxisFigure: false,
    createPointFigures: ({ chart, bounding, overlay, xAxis, yAxis }) => {
      if (!chart || !xAxis || !yAxis) return [];
      const ext = (overlay.extendData || {}) as {
        dominantCycleBars?: number;
        nextCycleTurnTime?: number;
        fibTimeZones?: Array<{ label: string; timestamp: number; isProjected: boolean }>;
        squareOf9Levels?: Array<{ label: string; price: number; kind: "support" | "resistance" }>;
        symbol?: string;
      };
      const figures: any[] = [];

      for (const fz of ext.fibTimeZones ?? []) {
        const x = tsToX(chart, xAxis, fz.timestamp);
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [{ x, y: 18 }, { x, y: bounding.height - 16 }] },
            styles: { color: fz.isProjected ? "rgba(168, 85, 247, 0.72)" : "rgba(56, 189, 248, 0.45)", size: 1.1, style: "dashed", dashedValue: [4, 4] },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: { x, y: 14, text: fz.label, align: "center", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: fz.isProjected ? "rgba(168, 85, 247, 0.9)" : "rgba(14, 116, 144, 0.85)",
              paddingLeft: 4,
              paddingRight: 4,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          }
        );
      }

      if (ext.nextCycleTurnTime) {
        const xc = tsToX(chart, xAxis, ext.nextCycleTurnTime);
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [{ x: xc, y: 24 }, { x: xc, y: bounding.height - 16 }] },
            styles: { color: "#f59e0b", size: 1.6, style: "dashed", dashedValue: [5, 3] },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: { x: xc, y: 32, text: `CYCLE TURN (${ext.dominantCycleBars ?? 14}b)`, align: "center", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: "#d97706",
              paddingLeft: 5,
              paddingRight: 5,
              paddingTop: 2,
              paddingBottom: 2,
              borderRadius: 3,
            },
          }
        );
      }

      for (const sq of (ext.squareOf9Levels ?? []).slice(0, 4)) {
        const y = yAxis.convertToPixel(sq.price);
        const color = sq.kind === "support" ? "#10b981" : "#ef4444";
        figures.push(
          {
            type: "line",
            ignoreEvent: true,
            attrs: { coordinates: [{ x: 0, y }, { x: bounding.width, y }] },
            styles: { color: `${color}88`, size: 1, style: "dashed", dashedValue: [3, 4] },
          },
          {
            type: "text",
            ignoreEvent: true,
            attrs: { x: 8, y: y - 9, text: `${sq.label} · ${formatAIPricePlain(sq.price, ext.symbol)}`, align: "left", baseline: "middle" },
            styles: {
              style: "fill",
              color: "#ffffff",
              size: 10,
              weight: "bold",
              family: '"IBM Plex Mono", ui-monospace, monospace',
              backgroundColor: color,
              paddingLeft: 4,
              paddingRight: 4,
              paddingTop: 1,
              paddingBottom: 1,
              borderRadius: 3,
            },
          }
        );
      }
      return figures;
    },
  });
}
