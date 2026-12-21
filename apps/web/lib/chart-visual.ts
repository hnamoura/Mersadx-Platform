import { detectAssetClass, isDelayedSymbol } from "@mersadx/shared";
import type { ChartThemePreset, ConnectionStatus, SurfaceStyle, Theme, UiDensity } from "@/lib/store";
import type { MacroChartEvent } from "@/lib/paper-trading";

export interface ResolvedCanvasPalette {
  preset: ChartThemePreset;
  isDark: boolean;
  bgSurface: string;
  bgSurface2: string;
  textColor: string;
  strongText: string;
  lineColor: string;
  gridLineColor: string;
  crosshairLineColor: string;
  crosshairTextBg: string;
  crosshairTextBorder: string;
  accentColor: string;
  upColor: string;
  downColor: string;
  yAxisWidth: number;
  canvasTextSize: number;
}

/**
 * Synchronized 100% opaque canvas palette for Auto / OLED / Navy / Paper
 * with crisp axis, grid, and crosshair contrast.
 */
export function resolveCanvasPalette(options: {
  theme: Theme;
  preset?: ChartThemePreset;
  surfaceStyle?: SurfaceStyle;
  gridOpacity?: number;
  uiDensity?: UiDensity;
  candleUpColor?: string | null;
  candleDownColor?: string | null;
}): ResolvedCanvasPalette {
  const {
    theme,
    preset = "default",
    surfaceStyle = "glass",
    gridOpacity = 1,
    uiDensity = "comfortable",
    candleUpColor,
    candleDownColor,
  } = options;

  const isPaper = preset === "paper";
  const isOled = preset === "oled" || (preset === "default" && surfaceStyle === "oled");
  const isMidnight = preset === "midnight";
  const isDark = isPaper ? false : isOled || isMidnight ? true : theme === "dark";

  const textColor = isPaper
    ? "#57534e"
    : isOled
      ? "#a1a1aa"
      : isDark
        ? "#94a3b8"
        : "#475569";
  const strongText = isPaper
    ? "#1c1917"
    : isOled
      ? "#f8fafc"
      : isDark
        ? "#eef2f7"
        : "#0f172a";
  const lineColor = isPaper
    ? "#d6cbb8"
    : isOled
      ? "#27272a"
      : isMidnight
        ? "#1e293b"
        : isDark
          ? "rgba(255, 255, 255, 0.08)"
          : "#cbd5e1";
  const gridLineColor = isPaper
    ? `rgba(120, 113, 108, ${0.24 * gridOpacity})`
    : isOled
      ? `rgba(255, 255, 255, ${0.06 * gridOpacity})`
      : isMidnight
        ? `rgba(148, 163, 184, ${0.08 * gridOpacity})`
        : isDark
          ? `rgba(255, 255, 255, ${0.032 * gridOpacity})`
          : `rgba(15, 23, 42, ${0.06 * gridOpacity})`;

  const bgSurface = isPaper
    ? "#fbf7ee"
    : isOled
      ? "#000000"
      : isMidnight
        ? "#0a1020"
        : isDark
          ? "#07090F"
          : "#ffffff";
  const bgSurface2 = isPaper
    ? "#f3ecdd"
    : isOled
      ? "#09090d"
      : isMidnight
        ? "#111a30"
        : isDark
          ? "#111624"
          : "#f1f5f9";

  const crosshairLineColor = isPaper
    ? "#57534e"
    : isOled
      ? "rgba(161, 161, 170, 0.35)"
      : isDark
        ? "rgba(148, 163, 184, 0.28)"
        : "rgba(71, 85, 105, 0.38)";
  const crosshairTextBg = isPaper
    ? "#f3ecdd"
    : isOled
      ? "#111116"
      : isMidnight
        ? "#111a30"
        : isDark
          ? "#111624"
          : "#f8fafc";
  const crosshairTextBorder = isPaper
    ? "#cbbda6"
    : isOled
      ? "#3f3f46"
      : isDark
        ? "rgba(255, 255, 255, 0.14)"
        : "#94a3b8";

  const accentColor = isDark ? "#7c3aed" : "#6d28d9";
  const upColor = candleUpColor || (isDark ? "#10b981" : "#047857");
  const downColor = candleDownColor || (isDark ? "#f43f5e" : "#be123c");
  const canvasTextSize = uiDensity === "compact" ? 10 : uiDensity === "large" ? 12 : 11;
  // Constrained within 58px-72px Y-axis terminal spec with breathing room for trailing digits
  const yAxisWidth = uiDensity === "compact" ? 68 : 72;

  return {
    preset,
    isDark,
    bgSurface,
    bgSurface2,
    textColor,
    strongText,
    lineColor,
    gridLineColor,
    crosshairLineColor,
    crosshairTextBg,
    crosshairTextBorder,
    accentColor,
    upColor,
    downColor,
    yAxisWidth,
    canvasTextSize,
  };
}

export interface MarketStatusMeta {
  key: "live" | "delayed" | "reconnecting" | "closed";
  tone: "green" | "amber" | "gray";
  ar: string;
  en: string;
}

/**
 * Computes the market status pill state for the unified OHLC Status Line.
 */
export function getMarketStatusMeta(
  symbol: string,
  connectionStatus: ConnectionStatus,
  nowMs: number = Date.now()
): MarketStatusMeta {
  if (connectionStatus === "reconnecting") {
    return { key: "reconnecting", tone: "amber", ar: "إعادة اتصال", en: "Reconnecting" };
  }
  const delayed = isDelayedSymbol(symbol) || connectionStatus === "delayed";
  if (delayed) {
    const assetClass = detectAssetClass(symbol);
    if (assetClass !== "crypto") {
      const now = new Date(nowMs);
      const day = now.getUTCDay();
      const hr = now.getUTCHours() + now.getUTCMinutes() / 60;
      const isWeekendClosed = day === 6 || (day === 5 && hr >= 22) || (day === 0 && hr < 22);
      if (isWeekendClosed) {
        return { key: "closed", tone: "gray", ar: "مغلق", en: "Closed" };
      }
    }
    return { key: "delayed", tone: "amber", ar: "متأخر", en: "Delayed" };
  }
  return { key: "live", tone: "green", ar: "مباشر", en: "Live" };
}

export interface MacroPinCluster<T extends MacroChartEvent & { x: number }> {
  id: string;
  x: number;
  events: T[];
  highestImpact: "high" | "medium" | "low";
}

const IMPACT_RANK: Record<"high" | "medium" | "low", number> = {
  high: 3,
  medium: 2,
  low: 1,
};

/**
 * Groups nearby economic-event badges along the X-axis into non-colliding
 * stacked clusters so adjacent markers never overlap.
 */
export function clusterMacroEventPins<T extends MacroChartEvent & { x: number }>(
  pins: T[],
  minGapPx = 28
): Array<MacroPinCluster<T>> {
  if (pins.length === 0) return [];
  const sorted = [...pins].sort((a, b) => a.x - b.x);
  const clusters: Array<MacroPinCluster<T>> = [];

  for (const pin of sorted) {
    const last = clusters[clusters.length - 1];
    if (last && Math.abs(pin.x - last.x) < minGapPx) {
      last.events.push(pin);
      const avgX = last.events.reduce((acc, ev) => acc + ev.x, 0) / last.events.length;
      last.x = Math.max(14, avgX);
      if (IMPACT_RANK[pin.impact] > IMPACT_RANK[last.highestImpact]) {
        last.highestImpact = pin.impact;
      }
    } else {
      clusters.push({
        id: pin.id,
        x: Math.max(14, pin.x),
        events: [pin],
        highestImpact: pin.impact,
      });
    }
  }
  return clusters;
}

export function formatCompactVolume(vol: number): string {
  if (!Number.isFinite(vol) || vol <= 0) return "0";
  if (vol >= 1e9) return `${(vol / 1e9).toFixed(2)}B`;
  if (vol >= 1e6) return `${(vol / 1e6).toFixed(2)}M`;
  if (vol >= 1e3) return `${(vol / 1e3).toFixed(1)}K`;
  return vol >= 100 ? vol.toFixed(0) : vol.toFixed(2);
}

export function hexToRgbaString(hex: string, alpha: number): string {
  const clean = hex.replace("#", "").trim();
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    if ([r, g, b].every(Number.isFinite)) return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  if (clean.length === 6) {
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    if ([r, g, b].every(Number.isFinite)) return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return hex;
}

export function clampFloatingPosition(
  x: number,
  y: number,
  width: number,
  height: number,
  boundsWidth: number,
  boundsHeight: number,
  pad = 8
): { x: number; y: number } {
  const maxX = Math.max(pad, boundsWidth - width - pad);
  const maxY = Math.max(pad, boundsHeight - height - pad);
  return {
    x: Math.round(Math.min(maxX, Math.max(pad, x))),
    y: Math.round(Math.min(maxY, Math.max(pad, y))),
  };
}

/**
 * Snaps a floating toolbar to the closest viewport/container edge while ensuring
 * it never collides with an optional top-left exclusion zone (e.g. 1-Click Buy/Sell).
 */
export function snapToNearestEdge(
  x: number,
  y: number,
  width: number,
  height: number,
  boundsWidth: number,
  boundsHeight: number,
  options?: {
    pad?: number;
    rightInset?: number;
    bottomInset?: number;
    avoidTopLeftBox?: { width: number; height: number } | null;
  }
): { x: number; y: number; edge: "top" | "bottom" | "left" | "right" } {
  const pad = options?.pad ?? 10;
  const rightInset = options?.rightInset ?? 0;
  const bottomInset = options?.bottomInset ?? 0;
  const usableW = Math.max(width + pad * 2, boundsWidth - rightInset);
  const usableH = Math.max(height + pad * 2, boundsHeight - bottomInset);

  const clamped = clampFloatingPosition(x, y, width, height, usableW, usableH, pad);
  const distLeft = clamped.x - pad;
  const distRight = Math.max(0, usableW - width - pad - clamped.x);
  const distTop = clamped.y - pad;
  const distBottom = Math.max(0, usableH - height - pad - clamped.y);

  const minDist = Math.min(distLeft, distRight, distTop, distBottom);
  let nextX = clamped.x;
  let nextY = clamped.y;
  let edge: "top" | "bottom" | "left" | "right" = "top";

  if (minDist === distTop) {
    edge = "top";
    nextY = pad;
  } else if (minDist === distBottom) {
    edge = "bottom";
    nextY = Math.max(pad, usableH - height - pad);
  } else if (minDist === distLeft) {
    edge = "left";
    nextX = pad;
  } else {
    edge = "right";
    nextX = Math.max(pad, usableW - width - pad);
  }

  const avoid = options?.avoidTopLeftBox;
  if (avoid && nextX < avoid.width + pad && nextY < avoid.height + pad) {
    // Push below the 1-Click Buy/Sell pill (or right of it if there's plenty of room)
    if (avoid.height + pad + height <= usableH - pad) {
      nextY = avoid.height + pad;
      edge = "left";
    } else {
      nextX = Math.min(usableW - width - pad, avoid.width + pad);
      edge = "top";
    }
  }

  return { x: Math.round(nextX), y: Math.round(nextY), edge };
}

/**
 * Clamps a context menu relative to its container while also guaranteeing it stays
 * inside the browser viewport bounds.
 */
export function clampContextMenuPosition(
  relX: number,
  relY: number,
  containerRect: { left: number; top: number; width: number; height: number },
  menuWidth = 220,
  menuHeight = 360,
  viewportWidth = 1280,
  viewportHeight = 800,
  pad = 8
): { x: number; y: number } {
  const maxRelX = Math.min(
    containerRect.width - menuWidth - pad,
    viewportWidth - containerRect.left - menuWidth - pad
  );
  const maxRelY = Math.min(
    containerRect.height - menuHeight - pad,
    viewportHeight - containerRect.top - menuHeight - pad
  );
  const minRelX = Math.max(pad, pad - containerRect.left);
  const minRelY = Math.max(pad, pad - containerRect.top);
  return {
    x: Math.round(Math.max(minRelX, Math.min(Math.max(minRelX, maxRelX), relX))),
    y: Math.round(Math.max(minRelY, Math.min(Math.max(minRelY, maxRelY), relY))),
  };
}
