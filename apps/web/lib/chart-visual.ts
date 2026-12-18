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
          ? "#232938"
          : "#cbd5e1";
  const gridLineColor = isPaper
    ? `rgba(120, 113, 108, ${0.24 * gridOpacity})`
    : isOled
      ? `rgba(255, 255, 255, ${0.08 * gridOpacity})`
      : isMidnight
        ? `rgba(148, 163, 184, ${0.14 * gridOpacity})`
        : isDark
          ? `rgba(148, 163, 184, ${0.11 * gridOpacity})`
          : `rgba(15, 23, 42, ${0.08 * gridOpacity})`;

  const bgSurface = isPaper
    ? "#fbf7ee"
    : isOled
      ? "#000000"
      : isMidnight
        ? "#0a1020"
        : isDark
          ? "#0f1117"
          : "#ffffff";
  const bgSurface2 = isPaper
    ? "#f3ecdd"
    : isOled
      ? "#09090d"
      : isMidnight
        ? "#111a30"
        : isDark
          ? "#161922"
          : "#f1f5f9";

  const crosshairLineColor = isPaper
    ? "#57534e"
    : isOled
      ? "#a1a1aa"
      : isDark
        ? "#94a3b8"
        : "#475569";
  const crosshairTextBg = isPaper
    ? "#f3ecdd"
    : isOled
      ? "#111116"
      : isMidnight
        ? "#111a30"
        : isDark
          ? "#1a1f2c"
          : "#f8fafc";
  const crosshairTextBorder = isPaper
    ? "#cbbda6"
    : isOled
      ? "#3f3f46"
      : isDark
        ? "#334155"
        : "#94a3b8";

  const accentColor = isDark ? "#7c3aed" : "#6d28d9";
  const upColor = candleUpColor || (isDark ? "#22c55e" : "#15803d");
  const downColor = candleDownColor || (isDark ? "#ef4444" : "#b91c1c");
  const canvasTextSize = uiDensity === "compact" ? 11 : uiDensity === "large" ? 13 : 12;
  // Constrained within 58px-72px Y-axis terminal spec
  const yAxisWidth = uiDensity === "compact" ? 60 : uiDensity === "large" ? 68 : 64;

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
