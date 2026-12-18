import { parse } from "@/lib/scripting/mersadscript/parser";
import { evaluate, type Candle, type EvalResult } from "@/lib/scripting/mersadscript/evaluator";
import type { IndicatorDef } from "@/lib/scripting/mersadscript/parser";

export type ScriptScreenerMatchMode =
  | "any_alert"
  | "any_marker"
  | "bull_marker"
  | "bear_marker"
  | "series_gt"
  | "series_lt";

export interface ScriptScreenerPreset {
  id: string;
  labelAr: string;
  labelEn: string;
  matchMode: ScriptScreenerMatchMode;
  lookbackBars: number;
  threshold?: number;
  source: string;
}

export const SCRIPT_SCREENER_PRESETS: ScriptScreenerPreset[] = [
  {
    id: "rsi-oversold",
    labelAr: "ارتداد RSI من تشبع بيعي",
    labelEn: "RSI Oversold Bounce",
    matchMode: "any_alert",
    lookbackBars: 3,
    source: `indicator "RSI Oversold Scan"

input len = 14 "RSI Length" (2..100)
input oversold = 35 "Oversold Level" (5..49)

let r = rsi(close, len)
draw r name "RSI" color sky width 2
level oversold name "OS" color green dashed

if crossup(r, oversold) or r < oversold then
  mark below "▲" color green
  alert "RSI oversold signal at {close}"
end`,
  },
  {
    id: "ema-bull-cross",
    labelAr: "تقاطع EMA صعودي (9/21)",
    labelEn: "EMA 9/21 Bull Cross",
    matchMode: "bull_marker",
    lookbackBars: 3,
    source: `indicator "EMA Bull Scan" overlay

input fast = 9 "Fast EMA" (1..100)
input slow = 21 "Slow EMA" (2..200)

let a = ema(close, fast)
let b = ema(close, slow)
draw a name "Fast" color blue width 2
draw b name "Slow" color yellow width 2

if crossup(a, b) then
  mark below "▲" color green
  alert "Bullish EMA cross at {close}"
end`,
  },
  {
    id: "volume-spike",
    labelAr: "انفجار حجم (> 2×)",
    labelEn: "Volume Spike (> 2x)",
    matchMode: "any_alert",
    lookbackBars: 2,
    source: `indicator "Volume Spike Scan"

input len = 20 "Avg Length" (3..100)
input mult = 2 "Multiplier" (1.2..10)

let avgVol = sma(volume, len)
let ratio = volume / avgVol
draw ratio name "Vol Ratio" color orange width 2
level mult name "Spike" color red dashed

if ratio >= mult then
  mark below "▲" color orange
  alert "Volume spike detected at {close}"
end`,
  },
  {
    id: "bb-lower-touch",
    labelAr: "كسر/لمس بولنجر السفلي",
    labelEn: "Bollinger Lower Touch",
    matchMode: "any_alert",
    lookbackBars: 2,
    source: `indicator "BB Lower Scan" overlay

input len = 20 "Length" (5..100)
input mult = 2 "Mult" (0.5..5)

let basis = sma(close, len)
let dev = stdev(close, len) * mult
let lower = basis - dev
draw basis name "Basis" color gray width 1 style dashed
draw lower name "Lower" color mint width 2

if low <= lower then
  mark below "▲" color mint
  alert "Price tested lower band at {close}"
end`,
  },
  {
    id: "breakout-20",
    labelAr: "اختراق قمة 20 شمعة",
    labelEn: "20-Bar High Breakout",
    matchMode: "any_alert",
    lookbackBars: 2,
    source: `indicator "High Breakout Scan" overlay

input len = 20 "Lookback" (5..200)
let prevHigh = highest(high[1], len)
draw prevHigh name "Resistance" color gold width 2 style dashed

if close > prevHigh then
  mark below "▲" color green
  alert "20-bar breakout at {close}"
end`,
  },
];

export interface ScriptScreenerOptions {
  matchMode: ScriptScreenerMatchMode;
  lookbackBars: number;
  threshold?: number;
  seriesIndex?: number;
  inputs?: Record<string, number | string | boolean>;
  symbol?: string;
}

export interface ScriptScanMatch {
  symbol: string;
  matched: boolean;
  reason: string;
  direction: "bull" | "bear" | "neutral";
  barsAgo: number | null;
  lastClose: number | null;
  primarySeriesName: string | null;
  primarySeriesValue: number | null;
  seriesValues: Array<{ name: string; value: number | null }>;
  error?: string;
}

export function compileMersadScriptForScreener(source: string):
  | { ok: true; def: IndicatorDef }
  | { ok: false; error: string } {
  const trimmed = source.trim();
  if (!trimmed) {
    return { ok: false, error: "Script source is empty" };
  }
  try {
    const def = parse(trimmed);
    return { ok: true, def };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function lastFinite(values: Array<number | null>): number | null {
  for (let i = values.length - 1; i >= 0; i -= 1) {
    const v = values[i];
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return null;
}

function findBarIndexByTime(candles: Candle[], time: number): number {
  for (let i = candles.length - 1; i >= 0; i -= 1) {
    if (candles[i].time === time) return i;
  }
  return -1;
}

export function evaluateScriptMatch(
  def: IndicatorDef,
  candles: Candle[],
  opts: ScriptScreenerOptions
): ScriptScanMatch {
  const symbol = (opts.symbol ?? "UNKNOWN").toUpperCase();
  if (!candles || candles.length < 2) {
    return {
      symbol,
      matched: false,
      reason: "Insufficient candles",
      direction: "neutral",
      barsAgo: null,
      lastClose: candles.length > 0 ? candles[candles.length - 1].close : null,
      primarySeriesName: null,
      primarySeriesValue: null,
      seriesValues: [],
    };
  }

  let result: EvalResult;
  try {
    result = evaluate(def, candles, opts.inputs ?? {}, { symbol });
  } catch (err) {
    return {
      symbol,
      matched: false,
      reason: "",
      direction: "neutral",
      barsAgo: null,
      lastClose: candles[candles.length - 1].close,
      primarySeriesName: null,
      primarySeriesValue: null,
      seriesValues: [],
      error: err instanceof Error ? err.message : String(err),
    };
  }

  const lastIdx = candles.length - 1;
  const lookback = Math.max(1, Math.min(50, Math.round(opts.lookbackBars || 1)));
  const minBar = Math.max(0, lastIdx - (lookback - 1));
  const seriesValues = result.series.slice(0, 4).map((s) => ({
    name: s.name,
    value: lastFinite(s.values),
  }));
  const chosenIdx = Math.max(0, Math.min(result.series.length - 1, opts.seriesIndex ?? 0));
  const primarySeries = result.series[chosenIdx];
  const primarySeriesValue = primarySeries ? lastFinite(primarySeries.values) : null;

  const base: Omit<ScriptScanMatch, "matched" | "reason" | "direction" | "barsAgo"> = {
    symbol,
    lastClose: candles[lastIdx].close,
    primarySeriesName: primarySeries?.name ?? null,
    primarySeriesValue,
    seriesValues,
  };

  if (opts.matchMode === "any_alert") {
    const allAlerts = result.alertHistory ?? result.alerts ?? [];
    for (let i = allAlerts.length - 1; i >= 0; i -= 1) {
      const a = allAlerts[i];
      const barIdx = typeof a.bar === "number" ? a.bar : findBarIndexByTime(candles, a.time);
      if (barIdx >= minBar && barIdx <= lastIdx) {
        const lowerMsg = a.message.toLowerCase();
        const dir: "bull" | "bear" | "neutral" =
          /bull|buy|long|oversold|breakout|صاعد|شراء|اختراق|بيعي/.test(lowerMsg)
            ? "bull"
            : /bear|sell|short|overbought|breakdown|هابط|بيع|كسر/.test(lowerMsg)
              ? "bear"
              : "neutral";
        return {
          ...base,
          matched: true,
          reason: a.message || "Alert triggered",
          direction: dir,
          barsAgo: lastIdx - barIdx,
        };
      }
    }
    return { ...base, matched: false, reason: "", direction: "neutral", barsAgo: null };
  }

  if (opts.matchMode === "any_marker" || opts.matchMode === "bull_marker" || opts.matchMode === "bear_marker") {
    for (let i = result.markers.length - 1; i >= 0; i -= 1) {
      const m = result.markers[i];
      const barIdx = findBarIndexByTime(candles, m.time);
      if (barIdx < minBar || barIdx > lastIdx) continue;
      if (opts.matchMode === "bull_marker" && m.position !== "below") continue;
      if (opts.matchMode === "bear_marker" && m.position !== "above") continue;
      return {
        ...base,
        matched: true,
        reason: m.position === "below" ? `Bullish marker ${m.symbol}` : `Bearish marker ${m.symbol}`,
        direction: m.position === "below" ? "bull" : "bear",
        barsAgo: lastIdx - barIdx,
      };
    }
    return { ...base, matched: false, reason: "", direction: "neutral", barsAgo: null };
  }

  const thr = typeof opts.threshold === "number" && Number.isFinite(opts.threshold) ? opts.threshold : 0;
  if (opts.matchMode === "series_gt") {
    if (primarySeriesValue !== null && primarySeriesValue > thr) {
      return {
        ...base,
        matched: true,
        reason: `${primarySeries?.name ?? "Series"} ${primarySeriesValue.toFixed(2)} > ${thr}`,
        direction: "bull",
        barsAgo: 0,
      };
    }
    return { ...base, matched: false, reason: "", direction: "neutral", barsAgo: null };
  }

  if (opts.matchMode === "series_lt") {
    if (primarySeriesValue !== null && primarySeriesValue < thr) {
      return {
        ...base,
        matched: true,
        reason: `${primarySeries?.name ?? "Series"} ${primarySeriesValue.toFixed(2)} < ${thr}`,
        direction: "bear",
        barsAgo: 0,
      };
    }
    return { ...base, matched: false, reason: "", direction: "neutral", barsAgo: null };
  }

  return { ...base, matched: false, reason: "", direction: "neutral", barsAgo: null };
}

export function runMersadScriptOnCandles(
  source: string,
  candles: Candle[],
  opts: ScriptScreenerOptions
): ScriptScanMatch {
  const compiled = compileMersadScriptForScreener(source);
  if (!compiled.ok) {
    return {
      symbol: (opts.symbol ?? "UNKNOWN").toUpperCase(),
      matched: false,
      reason: "",
      direction: "neutral",
      barsAgo: null,
      lastClose: candles.length > 0 ? candles[candles.length - 1].close : null,
      primarySeriesName: null,
      primarySeriesValue: null,
      seriesValues: [],
      error: compiled.error,
    };
  }
  return evaluateScriptMatch(compiled.def, candles, opts);
}
