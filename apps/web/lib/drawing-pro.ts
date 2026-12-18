import { formatAssetPrice } from "@mersadx/shared";

export interface DrawingPixelPoint {
  x: number;
  y: number;
}

export interface FibLevelPriceResult {
  ratio: number;
  price: number;
}

export interface TrendlineStatsResult {
  startPriceText: string;
  endPriceText: string;
  diff: number;
  pct: number;
  angleDeg: number;
  bars: number;
  duration: string;
  badgeText: string;
}

export interface PositionSizingResult {
  isLong: boolean;
  entry: number;
  tp: number;
  sl: number;
  rewardDist: number;
  riskDist: number;
  rr: number;
  tpPct: number;
  slPct: number;
  riskAmount: number;
  qty: number;
  notional: number;
}

export interface MagnetTargetResult {
  value: number;
  source: "O" | "H" | "L" | "C" | "IND";
  diff: number;
}

/**
 * Returns crisp high-contrast foreground text color (#0f172a or #ffffff)
 * for a given hex background badge color.
 */
export function getContrastTextColor(hex: string): string {
  const clean = (hex || "").trim().replace("#", "");
  let r = 124;
  let g = 58;
  let b = 237;
  if (clean.length === 3) {
    r = parseInt(clean[0] + clean[0], 16);
    g = parseInt(clean[1] + clean[1], 16);
    b = parseInt(clean[2] + clean[2], 16);
  } else if (clean.length >= 6) {
    r = parseInt(clean.slice(0, 2), 16);
    g = parseInt(clean.slice(2, 4), 16);
    b = parseInt(clean.slice(4, 6), 16);
  }
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return "#ffffff";
  // WCAG relative luminance
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.62 ? "#0f172a" : "#ffffff";
}

/**
 * Formats an exact asset price cleanly for axis badges and drawing labels.
 */
export function formatDrawingPrice(
  price: number,
  symbol?: string,
  precision?: number
): string {
  if (!Number.isFinite(price)) return "0.00";
  if (symbol) return formatAssetPrice(price, symbol);
  if (typeof precision === "number" && precision >= 0 && precision <= 10) {
    const abs = Math.abs(price);
    if (abs >= 1000) {
      return price.toLocaleString("en-US", {
        minimumFractionDigits: precision,
        maximumFractionDigits: precision,
      });
    }
    return price.toFixed(precision);
  }
  return formatAssetPrice(price);
}

/**
 * Formats a bar timestamp for persistent X-axis date badges.
 */
export function formatDrawingDate(timestamp: number, chart?: any): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return "";
  try {
    const inner = chart?.getInnerFormatter?.();
    if (inner && typeof inner.formatDate === "function") {
      return inner.formatDate(timestamp, "YYYY-MM-DD HH:mm", "crosshair");
    }
  } catch {
    // fallback to Intl below
  }
  const d = new Date(timestamp);
  if (Number.isNaN(d.getTime())) return "";
  const mo = String(d.getUTCMonth() + 1).padStart(2, "0");
  const da = String(d.getUTCDate()).padStart(2, "0");
  const hh = String(d.getUTCHours()).padStart(2, "0");
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  return `${mo}-${da} ${hh}:${mm}`;
}

export function formatDurationCompact(ms: number): string {
  const totalMin = Math.max(0, Math.round(ms / 60000));
  if (totalMin < 60) return `${totalMin}m`;
  const hrs = Math.floor(totalMin / 60);
  if (hrs < 24) return `${hrs}h ${totalMin % 60}m`;
  const days = Math.floor(hrs / 24);
  return `${days}d ${hrs % 24}h`;
}

/**
 * Builds a persistent colored Y-axis price pill figure compatible with KLineChart OverlayYAxisView.
 */
export function buildYAxisPriceBadge(params: {
  y: number;
  price: number;
  color: string;
  symbol?: string;
  chart?: any;
  bounding: { width: number; height: number };
  yAxis?: any;
  prefix?: string;
}): any {
  const { y, price, color, symbol, chart, bounding, yAxis, prefix } = params;
  if (!Number.isFinite(y) || !Number.isFinite(price)) return null;
  const isFromZero = Boolean(yAxis?.isFromZero?.());
  const textAlign = isFromZero ? "left" : "right";
  const x = isFromZero ? 0 : bounding.width;
  const precision = chart?.getSymbol?.()?.pricePrecision;
  const formatted = formatDrawingPrice(price, symbol, precision);
  const text = prefix ? `${prefix} ${formatted}` : formatted;
  const bg = color || "#7c3aed";
  return {
    type: "text",
    ignoreEvent: true,
    attrs: {
      x,
      y,
      text,
      align: textAlign,
      baseline: "middle",
    },
    styles: {
      style: "fill",
      color: getContrastTextColor(bg),
      backgroundColor: bg,
      borderColor: bg,
      borderSize: 1,
      borderRadius: 3,
      size: 11,
      weight: "bold",
      family: '"JetBrains Mono", ui-monospace, monospace',
      paddingLeft: 5,
      paddingRight: 5,
      paddingTop: 3,
      paddingBottom: 3,
    },
  };
}

/**
 * Builds a persistent colored X-axis date pill figure compatible with KLineChart OverlayXAxisView.
 */
export function buildXAxisDateBadge(params: {
  x: number;
  timestamp: number;
  color: string;
  chart?: any;
  bounding?: { width: number; height: number };
  prefix?: string;
}): any {
  const { x, timestamp, color, chart, prefix } = params;
  if (!Number.isFinite(x) || !Number.isFinite(timestamp) || timestamp <= 0) return null;
  const formatted = formatDrawingDate(timestamp, chart);
  if (!formatted) return null;
  const text = prefix ? `${prefix} ${formatted}` : formatted;
  const bg = color || "#7c3aed";
  return {
    type: "text",
    ignoreEvent: true,
    attrs: {
      x,
      y: 0,
      text,
      align: "center",
    },
    styles: {
      style: "fill",
      color: getContrastTextColor(bg),
      backgroundColor: bg,
      borderColor: bg,
      borderSize: 1,
      borderRadius: 3,
      size: 11,
      weight: "bold",
      family: '"JetBrains Mono", ui-monospace, monospace',
      paddingLeft: 6,
      paddingRight: 6,
      paddingTop: 3,
      paddingBottom: 3,
    },
  };
}

/**
 * Checks whether Y-axis price badges should be rendered for this overlay
 * (honoring both global and per-drawing overrides passed via extendData).
 */
export function isYAxisBadgeEnabled(overlay: any): boolean {
  const ext = overlay?.extendData;
  if (ext && typeof ext === "object" && typeof ext.showPriceOnYAxis === "boolean") {
    return ext.showPriceOnYAxis;
  }
  return true;
}

/**
 * Detects whether a chart or yAxis is currently in logarithmic scale mode.
 */
export function isChartLogScale(chart?: any, yAxis?: any, overlay?: any): boolean {
  const ext = overlay?.extendData;
  if (ext && typeof ext === "object" && typeof ext.fibLogScale === "boolean") {
    return ext.fibLogScale;
  }
  const yType = yAxis?.type ?? chart?.getStyles?.()?.yAxis?.type;
  return yType === "log";
}

/**
 * Computes Fibonacci Retracement or Extension price levels with optional reverse & log-scale support.
 */
export function computeFibLevelPrices(
  p0Value: number,
  p1Value: number,
  ratios: number[],
  opts?: {
    reverse?: boolean;
    logScale?: boolean;
    isExtension?: boolean;
    p2Value?: number;
  }
): FibLevelPriceResult[] {
  const reverse = Boolean(opts?.reverse);
  const logScale = Boolean(opts?.logScale);
  const isExtension = Boolean(opts?.isExtension);

  if (isExtension) {
    const anchor = typeof opts?.p2Value === "number" ? opts.p2Value : p1Value;
    const rawDiff = p1Value - p0Value;
    const diff = reverse ? -rawDiff : rawDiff;
    const canLog = logScale && p0Value > 0 && p1Value > 0 && anchor > 0;
    return ratios.map((ratio) => {
      if (canLog) {
        const factor = reverse ? p0Value / p1Value : p1Value / p0Value;
        return { ratio, price: anchor * Math.pow(factor, ratio) };
      }
      return { ratio, price: anchor + diff * ratio };
    });
  }

  // Retracement: level 0 at p1Value (end) and level 1 at p0Value (start), flipped when reverse=true
  const base = reverse ? p0Value : p1Value;
  const target = reverse ? p1Value : p0Value;
  const canLog = logScale && base > 0 && target > 0;

  return ratios.map((ratio) => {
    if (canLog) {
      return { ratio, price: base * Math.pow(target / base, ratio) };
    }
    return { ratio, price: base + (target - base) * ratio };
  });
}

/**
 * Computes comprehensive trendline/info-line stats (Δ price, Δ %, bar count, duration, slope angle).
 */
export function computeTrendlineStats(params: {
  p1Px: DrawingPixelPoint;
  p2Px: DrawingPixelPoint;
  v1: number;
  v2: number;
  ts1: number;
  ts2: number;
  dataIndex1?: number;
  dataIndex2?: number;
  chart?: any;
  symbol?: string;
}): TrendlineStatsResult {
  const { p1Px, p2Px, v1, v2, ts1, ts2, dataIndex1, dataIndex2, chart, symbol } = params;
  const diff = v2 - v1;
  const pct = v1 !== 0 ? (diff / Math.abs(v1)) * 100 : 0;
  const dx = p2Px.x - p1Px.x;
  const dy = -(p2Px.y - p1Px.y);
  const angleDeg = Math.hypot(dx, dy) > 1e-6 ? (Math.atan2(dy, dx) * 180) / Math.PI : 0;

  let bars = 0;
  const lo = Math.min(ts1, ts2);
  const hi = Math.max(ts1, ts2);
  const list = (chart?.getDataList?.() ?? []) as Array<{ timestamp: number }>;
  if (list.length > 0 && lo > 0 && hi > 0) {
    for (const b of list) {
      if (b.timestamp >= lo && b.timestamp <= hi) bars++;
    }
  } else if (typeof dataIndex1 === "number" && typeof dataIndex2 === "number") {
    bars = Math.abs(Math.round(dataIndex2) - Math.round(dataIndex1)) + 1;
  }
  const duration = lo > 0 && hi > 0 ? formatDurationCompact(hi - lo) : "0m";
  const precision = chart?.getSymbol?.()?.pricePrecision;
  const startPriceText = formatDrawingPrice(v1, symbol, precision);
  const endPriceText = formatDrawingPrice(v2, symbol, precision);
  const diffText = formatDrawingPrice(Math.abs(diff), symbol, precision);
  const sign = diff >= 0 ? "+" : "-";
  const pctSign = pct >= 0 ? "+" : "";
  const barLabel = bars > 0 ? ` · ${bars}b (${duration})` : "";
  const badgeText = `${sign}${diffText} (${pctSign}${pct.toFixed(2)}%)${barLabel} · ${angleDeg.toFixed(1)}°`;

  return {
    startPriceText,
    endPriceText,
    diff,
    pct,
    angleDeg,
    bars,
    duration,
    badgeText,
  };
}

/**
 * Computes R:R ratio and account risk % position sizing for Long/Short Position drawings.
 */
export function computePositionSizing(params: {
  entry: number;
  tp: number;
  sl: number;
  accountBalance: number;
  riskPct?: number;
  side?: "long" | "short";
}): PositionSizingResult {
  const { entry, tp, sl, accountBalance, riskPct = 1, side } = params;
  const isLong = side ? side === "long" : tp >= entry;
  const rewardDist = Math.abs(tp - entry);
  const riskDist = Math.abs(entry - sl);
  const rr = riskDist > 1e-12 ? rewardDist / riskDist : 0;
  const tpPct = entry !== 0 ? (rewardDist / Math.abs(entry)) * 100 : 0;
  const slPct = entry !== 0 ? (riskDist / Math.abs(entry)) * 100 : 0;
  const safeRiskPct = Math.max(0.01, Math.min(100, Number.isFinite(riskPct) ? riskPct : 1));
  const safeBalance = Math.max(0, Number.isFinite(accountBalance) ? accountBalance : 0);
  const riskAmount = safeBalance * (safeRiskPct / 100);
  const qty = riskDist > 1e-12 ? riskAmount / riskDist : 0;
  const notional = qty * Math.abs(entry);

  return {
    isLong,
    entry,
    tp,
    sl,
    rewardDist,
    riskDist,
    rr,
    tpPct,
    slPct,
    riskAmount,
    qty,
    notional,
  };
}

/**
 * Snaps point p1 relative to p0 to the nearest 45-degree increment (0°, 45°, 90°, ...).
 */
export function snapAngle45Px(
  p0: DrawingPixelPoint,
  p1: DrawingPixelPoint
): DrawingPixelPoint {
  const dx = p1.x - p0.x;
  const dy = p1.y - p0.y;
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-6) return { ...p1 };
  const angle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
  return {
    x: p0.x + Math.cos(angle) * dist,
    y: p0.y + Math.sin(angle) * dist,
  };
}

/**
 * Finds the nearest OHLC bar price or active indicator line value at a bar index.
 */
export function findNearestMagnetTarget(params: {
  rawValue: number;
  dataIndex: number;
  bars: Array<{ open: number; high: number; low: number; close: number }>;
  indicators?: Array<{ result?: Array<Record<string, unknown>> }>;
  mode: "off" | "weak" | "strong";
}): MagnetTargetResult | null {
  const { rawValue, dataIndex, bars, indicators = [], mode } = params;
  if (mode === "off" || !Number.isFinite(rawValue) || !Number.isFinite(dataIndex)) {
    return null;
  }
  const idx = Math.round(dataIndex);
  let bestVal = rawValue;
  let bestSource: MagnetTargetResult["source"] | null = null;
  let bestDiff =
    mode === "strong"
      ? Number.POSITIVE_INFINITY
      : Math.max(1e-9, Math.abs(rawValue) * 0.01);

  const bar = bars[idx];
  if (bar) {
    const candidates: Array<[MagnetTargetResult["source"], number]> = [
      ["H", bar.high],
      ["L", bar.low],
      ["O", bar.open],
      ["C", bar.close],
    ];
    for (const [src, val] of candidates) {
      if (!Number.isFinite(val)) continue;
      const diff = Math.abs(val - rawValue);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestVal = val;
        bestSource = src;
      }
    }
  }

  for (const ind of indicators) {
    const row = ind?.result?.[idx];
    if (!row || typeof row !== "object") continue;
    for (const val of Object.values(row)) {
      if (typeof val === "number" && Number.isFinite(val)) {
        const diff = Math.abs(val - rawValue);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestVal = val;
          bestSource = "IND";
        }
      }
    }
  }

  if (!bestSource) return null;
  return {
    value: bestVal,
    source: bestSource,
    diff: bestDiff,
  };
}
