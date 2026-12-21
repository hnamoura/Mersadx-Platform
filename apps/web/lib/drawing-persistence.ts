import { DEFAULT_SYMBOL, DEFAULT_TIMEFRAME } from "@/lib/stores/market-store";
import type { Drawing, DrawingTool } from "@/lib/stores/drawing-store";

export const VALID_DRAWING_TIMEFRAMES = new Set<string>([
  "1s",
  "5s",
  "10s",
  "15s",
  "30s",
  "1m",
  "3m",
  "5m",
  "15m",
  "30m",
  "1h",
  "2h",
  "4h",
  "6h",
  "8h",
  "12h",
  "1d",
  "3d",
  "1w",
  "1M",
  "1Y",
]);

/**
 * Default visibilityTf is `"all"` — matching DrawingPropertiesBar,
 * DrawingPropertiesModal, isDrawingVisibleForTimeframe, and cloud mode.
 * Only drawings explicitly marked `"current"` are scoped to a single timeframe key.
 */
export function isSharedVisibilityTf(
  visibilityTf: Drawing["visibilityTf"]
): boolean {
  return visibilityTf !== "current";
}

export function partitionDrawingsForStorage(drawings: Drawing[]): {
  shared: Drawing[];
  localOnly: Drawing[];
} {
  const shared: Drawing[] = [];
  const localOnly: Drawing[] = [];
  for (const d of drawings) {
    if (isSharedVisibilityTf(d.visibilityTf)) {
      shared.push(d);
    } else {
      localOnly.push(d);
    }
  }
  return { shared, localOnly };
}

export function serializeDrawingStyles(d: Drawing): Record<string, any> {
  return {
    symbol: d.symbol,
    color: d.color,
    visible: d.visible,
    locked: Boolean(d.locked),
    label: d.label,
    lineWidth: d.lineWidth,
    lineStyle: d.lineStyle,
    fillColor: d.fillColor,
    fillOpacity: d.fillOpacity,
    fontSize: d.fontSize,
    arrowHead: d.arrowHead,
    visibilityTf: d.visibilityTf ?? "all",
    textAlign: d.textAlign,
    degree: d.degree,
    extendLeft: d.extendLeft,
    extendRight: d.extendRight,
    fibLevels: d.fibLevels,
    groupId: d.groupId,
    vwapSource: d.vwapSource,
    vwapBands: d.vwapBands,
    ghostSeed: d.ghostSeed,
    showPriceOnYAxis: d.showPriceOnYAxis,
    showStats: d.showStats,
    showMidline: d.showMidline,
    fibReverse: d.fibReverse,
    fibLogScale: d.fibLogScale,
    textVAlign: d.textVAlign,
    riskPct: d.riskPct,
    accountSize: d.accountSize,
    source: d.source,
    updatedAt: d.updatedAt,
  };
}

export function hydrateDrawingRow(d: any): Drawing {
  const s = d?.styles_json ?? {};
  return {
    id: d.id,
    tool: d.overlay_type as DrawingTool,
    symbol:
      typeof d?.symbol === "string"
        ? d.symbol
        : typeof s?.symbol === "string"
          ? s.symbol
          : undefined,
    points: Array.isArray(d.points_json) ? d.points_json : [],
    color: s.color || "#7c3aed",
    visible: s.visible !== false,
    locked: Boolean(s.locked),
    label: typeof s.label === "string" ? s.label : undefined,
    lineWidth: typeof s.lineWidth === "number" ? s.lineWidth : undefined,
    lineStyle:
      s.lineStyle === "dashed" || s.lineStyle === "dotted" || s.lineStyle === "solid"
        ? s.lineStyle
        : undefined,
    fillColor: typeof s.fillColor === "string" ? s.fillColor : undefined,
    fillOpacity: typeof s.fillOpacity === "number" ? s.fillOpacity : undefined,
    fontSize: typeof s.fontSize === "number" ? s.fontSize : undefined,
    arrowHead:
      s.arrowHead === "none" || s.arrowHead === "end" || s.arrowHead === "both"
        ? s.arrowHead
        : undefined,
    timeframe: typeof d.timeframe === "string" ? d.timeframe : undefined,
    visibilityTf:
      s.visibilityTf === "current" ||
      s.visibilityTf === "all" ||
      s.visibilityTf === "above" ||
      s.visibilityTf === "below"
        ? s.visibilityTf
        : "all",
    textAlign:
      s.textAlign === "start" || s.textAlign === "center" || s.textAlign === "end"
        ? s.textAlign
        : undefined,
    extendLeft: typeof s.extendLeft === "boolean" ? s.extendLeft : undefined,
    extendRight: typeof s.extendRight === "boolean" ? s.extendRight : undefined,
    degree: typeof s.degree === "string" ? s.degree : undefined,
    fibLevels: Array.isArray(s.fibLevels) ? s.fibLevels : undefined,
    groupId: typeof s.groupId === "string" ? s.groupId : undefined,
    vwapSource:
      s.vwapSource === "close" ||
      s.vwapSource === "hl2" ||
      s.vwapSource === "ohlc4" ||
      s.vwapSource === "hlc3"
        ? s.vwapSource
        : undefined,
    vwapBands: typeof s.vwapBands === "number" ? s.vwapBands : undefined,
    ghostSeed: typeof s.ghostSeed === "number" ? s.ghostSeed : undefined,
    showPriceOnYAxis:
      typeof s.showPriceOnYAxis === "boolean" ? s.showPriceOnYAxis : undefined,
    showStats: typeof s.showStats === "boolean" ? s.showStats : undefined,
    showMidline: typeof s.showMidline === "boolean" ? s.showMidline : undefined,
    fibReverse: typeof s.fibReverse === "boolean" ? s.fibReverse : undefined,
    fibLogScale: typeof s.fibLogScale === "boolean" ? s.fibLogScale : undefined,
    textVAlign:
      s.textVAlign === "top" ||
      s.textVAlign === "middle" ||
      s.textVAlign === "bottom"
        ? s.textVAlign
        : undefined,
    riskPct: typeof s.riskPct === "number" ? s.riskPct : undefined,
    accountSize: typeof s.accountSize === "number" ? s.accountSize : undefined,
    source: s.source === "ai-promoted" || s.source === "user" ? s.source : undefined,
    updatedAt:
      typeof s.updatedAt === "number" && Number.isFinite(s.updatedAt)
        ? s.updatedAt
        : typeof d?.updated_at === "string" &&
            Number.isFinite(Date.parse(d.updated_at))
          ? Date.parse(d.updated_at)
          : typeof d?.created_at === "string" &&
              Number.isFinite(Date.parse(d.created_at))
            ? Date.parse(d.created_at)
            : undefined,
  };
}

export function readLocalDrawingsForScope(sym: string, tf: string): Drawing[] {
  if (typeof window === "undefined") return [];
  const scopedKey = `mersadx:drawings:${sym}:${tf}`;
  const sharedKey = `mersadx:drawings:${sym}:all`;
  const rawScoped =
    localStorage.getItem(scopedKey) ??
    (sym === DEFAULT_SYMBOL && tf === DEFAULT_TIMEFRAME
      ? localStorage.getItem("mersadx:drawings")
      : null);
  const rawShared = localStorage.getItem(sharedKey);
  const listScoped: Drawing[] = rawScoped ? JSON.parse(rawScoped) : [];
  const listShared: Drawing[] = rawShared ? JSON.parse(rawShared) : [];
  const byId = new Map<string, Drawing>();
  for (const d of [...listShared, ...listScoped]) {
    if (d?.id) byId.set(d.id, d);
  }
  return Array.from(byId.values());
}

export function getPendingDrawingsKey(userId: string): string {
  return `mersadx:drawings:pending:${userId}`;
}

export function readPendingDrawingIds(userId: string): Set<string> {
  if (typeof window === "undefined") return new Set();
  try {
    const raw = localStorage.getItem(getPendingDrawingsKey(userId));
    if (!raw) return new Set();
    const arr = JSON.parse(raw);
    return Array.isArray(arr)
      ? new Set(arr.filter((x): x is string => typeof x === "string"))
      : new Set();
  } catch {
    return new Set();
  }
}

export function persistPendingDrawingIds(
  userId: string,
  ids: Set<string>
): void {
  if (typeof window === "undefined") return;
  try {
    const key = getPendingDrawingsKey(userId);
    if (ids.size > 0) {
      localStorage.setItem(key, JSON.stringify(Array.from(ids)));
    } else {
      localStorage.removeItem(key);
    }
  } catch {
    // ignore
  }
}

export function resolveDrawingScopeForLoad(
  d: Drawing,
  targetTimeframe: string
): boolean {
  if (d.visibilityTf === "current") {
    return !d.timeframe || d.timeframe === targetTimeframe;
  }
  // Keep "all" | "above" | "below" | undefined in state so TF switches never drop them from storage;
  // KLineChartAdapter filters rendered overlays with isDrawingVisibleForTimeframe.
  return true;
}

export function mergeCloudAndLocalDrawings(
  cloudDrawings: Drawing[],
  localDrawings: Drawing[],
  pendingIds: Set<string>,
  targetTimeframe: string
): { merged: Drawing[]; toRetry: Drawing[] } {
  const byId = new Map<string, Drawing>();
  const retryMap = new Map<string, Drawing>();

  for (const cd of cloudDrawings) {
    if (cd?.id) byId.set(cd.id, cd);
  }

  for (const ld of localDrawings) {
    if (!ld?.id) continue;
    const cloud = byId.get(ld.id);
    if (!cloud) {
      if (pendingIds.has(ld.id)) {
        byId.set(ld.id, ld);
        retryMap.set(ld.id, ld);
      }
      continue;
    }
    const localUpdated = ld.updatedAt ?? 0;
    const cloudUpdated = cloud.updatedAt ?? 0;
    if (pendingIds.has(ld.id) || localUpdated > cloudUpdated) {
      byId.set(ld.id, ld);
      retryMap.set(ld.id, ld);
    }
  }

  const merged = Array.from(byId.values()).filter((d) =>
    resolveDrawingScopeForLoad(d, targetTimeframe)
  );
  return { merged, toRetry: Array.from(retryMap.values()) };
}
