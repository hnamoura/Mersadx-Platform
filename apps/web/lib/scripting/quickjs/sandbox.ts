// Pro JS Mode sandbox — quickjs-emscripten WASM VM
// Hard resource limits: 16 MB heap, 512 KB stack, 1500 ms deadline, no host globals.

import type { QuickJSContext, QuickJSHandle, QuickJSSyncVariant, QuickJSWASMModule } from "quickjs-emscripten";
import { newQuickJSWASMModuleFromVariant, newVariant, shouldInterruptAfterDeadline } from "quickjs-emscripten";
import { QuickJSFFI } from "@jitl/quickjs-wasmfile-release-sync/ffi";
import QuickJSRaw from "@jitl/quickjs-wasmfile-release-sync/emscripten-module";
import { normalizeOtherScriptSymbol } from "../other-aliases";

export type QuickJSCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

type QuickJSCtx = {
  candles: QuickJSCandle[];
  inputs: Record<string, number | string | boolean>;
  symbol: string;
    symbolHas: (needle: string) => boolean;
    moonPhase: () => number[];
    other: (sym: string, field?: "open" | "high" | "low" | "close" | "volume") => (number | null)[];
  ta: {
    ema: (values: (number | null)[], len: number) => (number | null)[];
    sma: (values: (number | null)[], len: number) => (number | null)[];
    wma: (values: (number | null)[], len: number) => (number | null)[];
    hma: (values: (number | null)[], len: number) => (number | null)[];
    rsi: (values: (number | null)[], len: number) => (number | null)[];
    atr: (candles: Array<{ high: number; low: number; close: number }>, len: number) => (number | null)[];
    stdev: (values: (number | null)[], len: number) => (number | null)[];
    change: (values: (number | null)[], len?: number) => (number | null)[];
    roc: (values: (number | null)[], len?: number) => (number | null)[];
    highest: (values: (number | null)[], len: number) => (number | null)[];
    lowest: (values: (number | null)[], len: number) => (number | null)[];
    crossup: (a: (number | null)[] | number, b: (number | null)[] | number) => boolean[];
    crossdown: (a: (number | null)[] | number, b: (number | null)[] | number) => boolean[];
    round: (values: (number | null)[] | number | null, nd?: number) => (number | null)[] | number | null;
    min: (a: (number | null)[] | number | null, b: (number | null)[] | number | null) => (number | null)[] | number | null;
    max: (a: (number | null)[] | number | null, b: (number | null)[] | number | null) => (number | null)[] | number | null;
    nz: (values: (number | null)[] | number | null, fallback?: number) => (number | null)[] | number;
  };
};

export type QuickJSSandboxOutput = {
  series: Array<{
    name: string;
    color: string;
    width: number;
    style?: "solid" | "dashed" | "histogram";
    drawStyle?: "line" | "columns" | "dots" | "area" | "steps";
    values: (number | null)[];
    colors?: (string | null)[];
  }>;
  markers: Array<{
    time: number;
    price: number;
    symbol: string;
    color: string;
    position: "above" | "below";
  }>;
  alerts: Array<{
    time: number;
    price: number;
    message: string;
    bar?: number;
  }>;
  alertHistory?: Array<{
    time: number;
    price: number;
    message: string;
    bar?: number;
  }>;
  levels?: Array<{ value: number; name?: string; color: string; dashed: boolean }>;
  drawings?: Array<Record<string, any>>;
  panels?: Array<Record<string, any>>;
  paintBars?: Array<{ bar: number; time: number; color: string }>;
  tables?: Array<{ name: string; value: string; color: string }>;
  info?: Record<string, string>;
  logs?: string[];
  strategy?: {
    trades: Array<{
      side: "buy" | "sell";
      entryTime: number;
      entryPrice: number;
      exitTime: number;
      exitPrice: number;
      pnl: number;
      pnlPct: number;
    }>;
    totalTrades: number;
    winRate: number;
    profitFactor: number;
    netProfit: number;
    netProfitPct: number;
    maxDrawdownPct: number;
    equityCurve: number[];
  };
};

export const LIMITS = {
  memory: 16 * 1024 * 1024,
  stack: 512 * 1024,
  deadlineMs: 1500,
};

// ── Pure TA helpers (null-safe warmup chaining) ────────────────────────────

function ema(values: (number | null)[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 1));
  const out: (number | null)[] = [];
  const k = 2 / (n + 1);
  let prev: number | null = null;
  for (const v of values) {
    if (v === null || v === undefined || !Number.isFinite(v)) {
      out.push(null);
      continue;
    }
    prev = prev === null ? v : v * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function sma(values: (number | null)[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 1));
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < n - 1) {
      out.push(null);
      continue;
    }
    let sum = 0;
    let cnt = 0;
    for (let j = 0; j < n; j++) {
      const val = values[i - j];
      if (val !== null && val !== undefined && Number.isFinite(val)) {
        sum += val;
        cnt++;
      }
    }
    out.push(cnt === n ? sum / n : null);
  }
  return out;
}

function wma(values: (number | null)[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 1));
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < n - 1) {
      out.push(null);
      continue;
    }
    let sum = 0;
    let wsum = 0;
    let valid = true;
    for (let j = 0; j < n; j++) {
      const val = values[i - j];
      if (val === null || val === undefined || !Number.isFinite(val)) {
        valid = false;
        break;
      }
      const w = n - j;
      sum += val * w;
      wsum += w;
    }
    out.push(valid && wsum > 0 ? sum / wsum : null);
  }
  return out;
}

function hma(values: (number | null)[], len: number): (number | null)[] {
  const n = Math.max(2, Math.round(len || 9));
  const half = wma(values, Math.max(1, Math.floor(n / 2)));
  const full = wma(values, n);
  const diff = half.map((h, i) => (h !== null && full[i] !== null ? 2 * h - full[i]! : null));
  return wma(diff, Math.max(1, Math.round(Math.sqrt(n))));
}

function rsi(values: (number | null)[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 14));
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < n) {
      out.push(null);
      continue;
    }
    let avgGain = 0;
    let avgLoss = 0;
    let valid = true;
    for (let j = 1; j <= n; j++) {
      const cur = values[i - j + 1];
      const prev = values[i - j];
      if (cur === null || prev === null || !Number.isFinite(cur) || !Number.isFinite(prev)) {
        valid = false;
        break;
      }
      const c = cur - prev;
      avgGain += c > 0 ? c : 0;
      avgLoss += c < 0 ? -c : 0;
    }
    if (!valid) {
      out.push(null);
      continue;
    }
    avgGain /= n;
    avgLoss /= n;
    out.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss));
  }
  return out;
}

function atr(candles: Array<{ high: number; low: number; close: number }>, len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 14));
  const out: (number | null)[] = [];
  const trs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    let tr = c.high - c.low;
    if (i > 0) {
      const pc = candles[i - 1].close;
      tr = Math.max(tr, Math.abs(c.high - pc), Math.abs(c.low - pc));
    }
    trs.push(tr);
    if (i < n) {
      out.push(null);
      continue;
    }
    let sum = 0;
    for (let j = 0; j < n; j++) sum += trs[i - j];
    out.push(sum / n);
  }
  return out;
}

function stdev(values: (number | null)[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 20));
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < n - 1) {
      out.push(null);
      continue;
    }
    const win: number[] = [];
    let valid = true;
    for (let j = 0; j < n; j++) {
      const val = values[i - j];
      if (val === null || val === undefined || !Number.isFinite(val)) {
        valid = false;
        break;
      }
      win.push(val);
    }
    if (!valid) {
      out.push(null);
      continue;
    }
    const mean = win.reduce((s, x) => s + x, 0) / n;
    const sq = win.reduce((s, x) => s + (x - mean) ** 2, 0);
    out.push(Math.sqrt(sq / n));
  }
  return out;
}

function change(values: (number | null)[], len = 1): (number | null)[] {
  const n = Math.max(1, Math.round(len || 1));
  return values.map((v, i) => {
    const p = i >= n ? values[i - n] : null;
    return v !== null && p !== null ? v - p : null;
  });
}

function roc(values: (number | null)[], len = 9): (number | null)[] {
  const n = Math.max(1, Math.round(len || 9));
  return values.map((v, i) => {
    const p = i >= n ? values[i - n] : null;
    return v !== null && p !== null && p !== 0 ? ((v - p) / p) * 100 : null;
  });
}

function highest(values: (number | null)[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 1));
  return values.map((_, i) => {
    if (i < n - 1) return null;
    let hi = -Infinity;
    for (let j = 0; j < n; j++) {
      const v = values[i - j];
      if (v !== null && Number.isFinite(v) && v > hi) hi = v;
    }
    return Number.isFinite(hi) ? hi : null;
  });
}

function lowest(values: (number | null)[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 1));
  return values.map((_, i) => {
    if (i < n - 1) return null;
    let lo = Infinity;
    for (let j = 0; j < n; j++) {
      const v = values[i - j];
      if (v !== null && Number.isFinite(v) && v < lo) lo = v;
    }
    return Number.isFinite(lo) ? lo : null;
  });
}

function _toCrossArr(val: (number | null)[] | number, len: number): (number | null)[] {
  return Array.isArray(val) ? val : new Array<number>(len).fill(val);
}

function crossup(a: (number | null)[] | number, b: (number | null)[] | number): boolean[] {
  const n = Math.max(Array.isArray(a) ? a.length : 0, Array.isArray(b) ? b.length : 0);
  const aa = _toCrossArr(a, n);
  const bb = _toCrossArr(b, n);
  return aa.map((va, i) => {
    if (i === 0) return false;
    const vb = bb[i];
    const pa = aa[i - 1];
    const pb = bb[i - 1];
    return va !== null && vb !== null && pa !== null && pb !== null && pa <= pb && va > vb;
  });
}

function crossdown(a: (number | null)[] | number, b: (number | null)[] | number): boolean[] {
  const n = Math.max(Array.isArray(a) ? a.length : 0, Array.isArray(b) ? b.length : 0);
  const aa = _toCrossArr(a, n);
  const bb = _toCrossArr(b, n);
  return aa.map((va, i) => {
    if (i === 0) return false;
    const vb = bb[i];
    const pa = aa[i - 1];
    const pb = bb[i - 1];
    return va !== null && vb !== null && pa !== null && pb !== null && pa >= pb && va < vb;
  });
}

function roundVal(v: (number | null)[] | number | null, nd = 0): (number | null)[] | number | null {
  const scale = 10 ** Math.max(0, Math.min(8, Math.round(nd || 0)));
  const fn = (n: number) => Math.round(n * scale) / scale;
  if (Array.isArray(v)) return v.map((x) => (x !== null && Number.isFinite(x) ? fn(x) : null));
  return v !== null && Number.isFinite(v) ? fn(v) : null;
}

function minVal(a: (number | null)[] | number | null, b: (number | null)[] | number | null): (number | null)[] | number | null {
  if (Array.isArray(a) || Array.isArray(b)) {
    const la = Array.isArray(a) ? a : [a];
    const lb = Array.isArray(b) ? b : [b];
    const n = Math.max(la.length, lb.length);
    return Array.from({ length: n }, (_, i) => {
      const va = Array.isArray(a) ? la[i] : la[0];
      const vb = Array.isArray(b) ? lb[i] : lb[0];
      return va !== null && va !== undefined && vb !== null && vb !== undefined ? Math.min(va, vb) : null;
    });
  }
  return a !== null && b !== null && a !== undefined && b !== undefined ? Math.min(a, b) : null;
}

function maxVal(a: (number | null)[] | number | null, b: (number | null)[] | number | null): (number | null)[] | number | null {
  if (Array.isArray(a) || Array.isArray(b)) {
    const la = Array.isArray(a) ? a : [a];
    const lb = Array.isArray(b) ? b : [b];
    const n = Math.max(la.length, lb.length);
    return Array.from({ length: n }, (_, i) => {
      const va = Array.isArray(a) ? la[i] : la[0];
      const vb = Array.isArray(b) ? lb[i] : lb[0];
      return va !== null && va !== undefined && vb !== null && vb !== undefined ? Math.max(va, vb) : null;
    });
  }
  return a !== null && b !== null && a !== undefined && b !== undefined ? Math.max(a, b) : null;
}

function nzVal(v: (number | null)[] | number | null, fallback = 0): (number | null)[] | number {
  const fb = Number.isFinite(fallback) ? fallback : 0;
  if (Array.isArray(v)) return v.map((x) => (x === null || x === undefined || !Number.isFinite(x) ? fb : x));
  return v === null || v === undefined || !Number.isFinite(v) ? fb : v;
}

export const TA_HELPERS = { ema, sma, wma, hma, rsi, atr, stdev, change, roc, highest, lowest, crossup, crossdown, round: roundVal, min: minVal, max: maxVal, nz: nzVal };

// ── Static-import QuickJS WASM module init (zero dynamic import splits) ────

let quickjsModule: QuickJSWASMModule | null = null;
let quickjsInit: Promise<QuickJSWASMModule> | null = null;

function createStaticVariant(): QuickJSSyncVariant {
  const baseVariant: QuickJSSyncVariant = {
    type: "sync",
    importFFI: async () => QuickJSFFI,
    importModuleLoader: async () => QuickJSRaw,
  };
  const isNodeRuntime =
    typeof process === "object" && Boolean((process as { versions?: { node?: string } })?.versions?.node);
  if (!isNodeRuntime && typeof self !== "undefined") {
    let workerOrigin =
      typeof self.location?.origin === "string" &&
      self.location.origin !== "null" &&
      self.location.origin.startsWith("http")
        ? self.location.origin
        : "";
    if (!workerOrigin && typeof self.location?.href === "string" && self.location.href.startsWith("blob:http")) {
      try {
        workerOrigin = new URL(self.location.href.slice(5)).origin;
      } catch {
        workerOrigin = "";
      }
    }
    if (workerOrigin) {
      return newVariant(baseVariant, {
        wasmLocation: `${workerOrigin}/wasm/quickjs-emscripten.wasm`,
      });
    }
  }
  return baseVariant;
}

async function ensureQuickJSModule(): Promise<QuickJSWASMModule> {
  if (quickjsModule) return quickjsModule;
  if (!quickjsInit) {
    quickjsInit = newQuickJSWASMModuleFromVariant(createStaticVariant()).then((mod) => {
      quickjsModule = mod;
      return mod;
    });
  }
  return quickjsInit;
}

function setPropAndDispose(context: QuickJSContext, target: QuickJSHandle, key: string | number, valHandle: QuickJSHandle) {
  context.setProp(target, key, valHandle);
  valHandle.dispose();
}

// ── Inject read-only ctx object into the QuickJS context ───────────────────

export function injectCtx(
  context: QuickJSContext,
  candles: QuickJSCtx["candles"],
  inputs: Record<string, number | string | boolean>,
  options?: {
    symbol?: string;
    otherCandles?: Record<string, QuickJSCandle[]>;
    logs?: string[];
    theme?: "dark" | "light";
    drawingsMap?: Map<number, Record<string, any>>;
  }
): QuickJSHandle {
  const ctx = context.newObject();

  setPropAndDispose(context, ctx, "symbol", context.newString(options?.symbol ?? "BTCUSDT"));
  setPropAndDispose(context, ctx, "theme", context.newString(options?.theme ?? "dark"));

  const maxArrLen = Math.max(candles.length * 4, 25000);
  const readNullableSeries = (handle: QuickJSHandle): (number | null)[] => {
    const rawLen = handle ? (context.getLength(handle) ?? 0) : 0;
    const len = Math.min(Math.max(0, rawLen), maxArrLen);
    const out: (number | null)[] = [];
    for (let i = 0; i < len; i++) {
      const v = context.getProp(handle, i);
      const t = context.typeof(v);
      if (t === "number") {
        const n = context.getNumber(v);
        out.push(Number.isFinite(n) ? n : null);
      } else {
        out.push(null);
      }
      v.dispose();
    }
    return out;
  };

  setPropAndDispose(
    context,
    ctx,
    "log",
    context.newFunction("log", (msgH: QuickJSHandle) => {
      if (options?.logs && msgH) {
        options.logs.push(String(context.dump(msgH)));
      }
      return context.undefined;
    })
  );

  setPropAndDispose(
    context,
    ctx,
    "symbolHas",
    context.newFunction("symbolHas", (needleH: QuickJSHandle) => {
      const needle = String(needleH ? context.dump(needleH) : "").toUpperCase();
      const symStr = String(options?.symbol ?? "BTCUSDT").toUpperCase();
      return symStr.includes(needle) ? context.true : context.false;
    })
  );

  setPropAndDispose(
    context,
    ctx,
    "moonPhase",
    context.newFunction("moonPhase", () => {
      const SYNODIC = 2551442.896;
      const EPOCH_NEW = 947182440;
      const arr = context.newArray();
      for (let i = 0; i < candles.length; i++) {
        const sec = candles[i].time > 1e11 ? candles[i].time / 1000 : candles[i].time;
        const p = ((sec - EPOCH_NEW) / SYNODIC) % 1;
        const val = Number((p < 0 ? p + 1 : p).toFixed(4));
        setPropAndDispose(context, arr, i, context.newNumber(val));
      }
      return arr;
    })
  );

  setPropAndDispose(
    context,
    ctx,
    "other",
    context.newFunction("other", (symH: QuickJSHandle, fieldH?: QuickJSHandle, backH?: QuickJSHandle) => {
      const rawSym = String(symH ? context.dump(symH) : "").trim();
      const upperSym = rawSym.toUpperCase();
      const normSym = normalizeOtherScriptSymbol(rawSym);
      const fieldRaw = (fieldH ? String(context.dump(fieldH)) : "close").toLowerCase();
      const field = (["open", "high", "low", "close", "volume"].includes(fieldRaw)
        ? fieldRaw
        : "close") as "open" | "high" | "low" | "close" | "volume";
      const back = backH && context.typeof(backH) === "number" ? Math.max(0, Math.trunc(context.getNumber(backH))) : 0;
      const srcRaw =
        options?.otherCandles?.[normSym] ??
        options?.otherCandles?.[upperSym] ??
        options?.otherCandles?.[rawSym];
      const src = srcRaw && srcRaw.length > 0 ? [...srcRaw].sort((a, b) => a.time - b.time) : null;
      const arr = context.newArray();
      for (let i = 0; i < candles.length; i++) {
        let m: QuickJSCandle | undefined;
        if (src) {
          let lo = 0;
          let hi = src.length - 1;
          let best = -1;
          while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (src[mid].time <= candles[i].time) {
              best = mid;
              lo = mid + 1;
            } else {
              hi = mid - 1;
            }
          }
          const matchedIdx = best - back;
          if (best >= 0 && matchedIdx >= 0) m = src[matchedIdx];
        }
        const val = m ? m[field] ?? m.close : null;
        if (val === null || val === undefined || !Number.isFinite(val)) {
          context.setProp(arr, i, context.null);
        } else {
          setPropAndDispose(context, arr, i, context.newNumber(val));
        }
      }
      return arr;
    })
  );

  // ctx.candles
  const candlesArr = context.newArray();
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const candleObj = context.newObject();
    setPropAndDispose(context, candleObj, "time", context.newNumber(c.time));
    setPropAndDispose(context, candleObj, "open", context.newNumber(c.open));
    setPropAndDispose(context, candleObj, "high", context.newNumber(c.high));
    setPropAndDispose(context, candleObj, "low", context.newNumber(c.low));
    setPropAndDispose(context, candleObj, "close", context.newNumber(c.close));
    setPropAndDispose(context, candleObj, "volume", context.newNumber(c.volume));
    setPropAndDispose(context, candlesArr, i, candleObj);
  }
  setPropAndDispose(context, ctx, "candles", candlesArr);

  // ctx.inputs
  const inputsObj = context.newObject();
  for (const [key, val] of Object.entries(inputs)) {
    if (typeof val === "number") {
      setPropAndDispose(context, inputsObj, key, context.newNumber(val));
    } else if (typeof val === "string") {
      setPropAndDispose(context, inputsObj, key, context.newString(val));
    } else if (typeof val === "boolean") {
      context.setProp(inputsObj, key, val ? context.true : context.false);
    }
  }
  setPropAndDispose(context, ctx, "inputs", inputsObj);

  // ctx.ta — pure TA helper functions (QuickJS passes variadic args)
  const taObj = context.newObject();

  const wrapSeriesTA = (
    fn: (values: (number | null)[], len: number) => (number | null)[],
    defaultLen = 14
  ) =>
    context.newFunction("ta_fn", (valuesHandle: QuickJSHandle, lenHandle: QuickJSHandle) => {
      const values = readNullableSeries(valuesHandle);
      const rawN = lenHandle && context.typeof(lenHandle) === "number" ? context.getNumber(lenHandle) : defaultLen;
      const n = Number.isFinite(rawN) ? Math.max(1, Math.min(5000, Math.round(rawN))) : defaultLen;
      const result = fn(values, n);
      const arr = context.newArray();
      for (let i = 0; i < result.length; i++) {
        const val = result[i];
        if (val === null || val === undefined || !Number.isFinite(val)) {
          context.setProp(arr, i, context.null);
        } else {
          setPropAndDispose(context, arr, i, context.newNumber(val));
        }
      }
      return arr;
    });

  const readSeriesOrScalar = (handle: QuickJSHandle, fallbackLen: number): (number | null)[] => {
    if (handle && context.typeof(handle) === "number") {
      const n = context.getNumber(handle);
      return new Array<number | null>(fallbackLen).fill(Number.isFinite(n) ? n : null);
    }
    return readNullableSeries(handle);
  };

  const toJsValOrArray = (res: (number | null)[] | number | null): QuickJSHandle => {
    if (!Array.isArray(res)) {
      return res !== null && res !== undefined && Number.isFinite(res)
        ? context.newNumber(res)
        : context.null;
    }
    const arr = context.newArray();
    for (let i = 0; i < res.length; i++) {
      const val = res[i];
      if (val === null || val === undefined || !Number.isFinite(val)) {
        context.setProp(arr, i, context.null);
      } else {
        setPropAndDispose(context, arr, i, context.newNumber(val));
      }
    }
    return arr;
  };

  const wrapCrossTA = (fn: (a: (number | null)[] | number, b: (number | null)[] | number) => boolean[]) =>
    context.newFunction("ta_cross", (aH: QuickJSHandle, bH: QuickJSHandle) => {
      const aLen = aH && context.typeof(aH) !== "number" ? Math.min(context.getLength(aH) ?? candles.length, maxArrLen) : candles.length;
      const bLen = bH && context.typeof(bH) !== "number" ? Math.min(context.getLength(bH) ?? candles.length, maxArrLen) : candles.length;
      const maxLen = Math.min(Math.max(aLen, bLen), maxArrLen);
      const a = readSeriesOrScalar(aH, maxLen);
      const b = readSeriesOrScalar(bH, maxLen);
      const res = fn(a, b);
      const arr = context.newArray();
      for (let i = 0; i < res.length; i++) {
        context.setProp(arr, i, res[i] ? context.true : context.false);
      }
      return arr;
    });

  const wrapAtr = (
    fn: (candles: Array<{ high: number; low: number; close: number }>, len: number) => (number | null)[]
  ) =>
    context.newFunction("ta_fn", (candlesHandle: QuickJSHandle, lenHandle: QuickJSHandle) => {
      const rawLen = candlesHandle ? (context.getLength(candlesHandle) ?? 0) : 0;
      const len = Math.min(Math.max(0, rawLen), maxArrLen);
      const cs: Array<{ high: number; low: number; close: number }> = [];
      for (let i = 0; i < len; i++) {
        const c = context.getProp(candlesHandle, i);
        if (!c || context.typeof(c) !== "object") {
          c?.dispose();
          cs.push({ high: 0, low: 0, close: 0 });
          continue;
        }
        const hiH = context.getProp(c, "high");
        const loH = context.getProp(c, "low");
        const clH = context.getProp(c, "close");
        const hV = context.typeof(hiH) === "number" ? context.getNumber(hiH) : 0;
        const lV = context.typeof(loH) === "number" ? context.getNumber(loH) : 0;
        const cV = context.typeof(clH) === "number" ? context.getNumber(clH) : 0;
        cs.push({
          high: Number.isFinite(hV) ? hV : 0,
          low: Number.isFinite(lV) ? lV : 0,
          close: Number.isFinite(cV) ? cV : 0,
        });
        hiH.dispose();
        loH.dispose();
        clH.dispose();
        c.dispose();
      }
      const rawN = lenHandle && context.typeof(lenHandle) === "number" ? context.getNumber(lenHandle) : 14;
      const n = Number.isFinite(rawN) ? Math.max(1, Math.min(500, Math.round(rawN))) : 14;
      const result = fn(cs, n);
      const arr = context.newArray();
      for (let i = 0; i < result.length; i++) {
        const val = result[i];
        if (val === null || val === undefined || !Number.isFinite(val)) {
          context.setProp(arr, i, context.null);
        } else {
          setPropAndDispose(context, arr, i, context.newNumber(val));
        }
      }
      return arr;
    });

  setPropAndDispose(context, taObj, "ema", wrapSeriesTA(TA_HELPERS.ema, 14));
  setPropAndDispose(context, taObj, "sma", wrapSeriesTA(TA_HELPERS.sma, 14));
  setPropAndDispose(context, taObj, "wma", wrapSeriesTA(TA_HELPERS.wma, 14));
  setPropAndDispose(context, taObj, "hma", wrapSeriesTA(TA_HELPERS.hma, 9));
  setPropAndDispose(context, taObj, "rsi", wrapSeriesTA(TA_HELPERS.rsi, 14));
  setPropAndDispose(context, taObj, "atr", wrapAtr(TA_HELPERS.atr));
  setPropAndDispose(context, taObj, "stdev", wrapSeriesTA(TA_HELPERS.stdev, 20));
  setPropAndDispose(context, taObj, "change", wrapSeriesTA(TA_HELPERS.change, 1));
  setPropAndDispose(context, taObj, "roc", wrapSeriesTA(TA_HELPERS.roc, 9));
  setPropAndDispose(context, taObj, "highest", wrapSeriesTA(TA_HELPERS.highest, 14));
  setPropAndDispose(context, taObj, "lowest", wrapSeriesTA(TA_HELPERS.lowest, 14));
  setPropAndDispose(context, taObj, "crossup", wrapCrossTA(TA_HELPERS.crossup));
  setPropAndDispose(context, taObj, "crossdown", wrapCrossTA(TA_HELPERS.crossdown));
  const toArgScalarOrSeries = (handle?: QuickJSHandle): (number | null)[] | number | null => {
    if (!handle) return null;
    const t = context.typeof(handle);
    if (t === "number") {
      const n = context.getNumber(handle);
      return Number.isFinite(n) ? n : null;
    }
    if (t === "undefined") return null;
    if (t === "object") {
      const len = context.getLength(handle);
      if (len === undefined) {
        const dumped = context.dump(handle);
        return dumped === null || dumped === undefined ? null : Number.isFinite(Number(dumped)) ? Number(dumped) : null;
      }
    }
    return readNullableSeries(handle);
  };

  setPropAndDispose(
    context,
    taObj,
    "round",
    context.newFunction("round", (valH: QuickJSHandle, ndH?: QuickJSHandle) => {
      const v = toArgScalarOrSeries(valH);
      const nd = ndH && context.typeof(ndH) === "number" ? context.getNumber(ndH) : 0;
      return toJsValOrArray(TA_HELPERS.round(v, nd));
    })
  );
  setPropAndDispose(
    context,
    taObj,
    "min",
    context.newFunction("min", (aH: QuickJSHandle, bH: QuickJSHandle) => {
      return toJsValOrArray(TA_HELPERS.min(toArgScalarOrSeries(aH), toArgScalarOrSeries(bH)));
    })
  );
  setPropAndDispose(
    context,
    taObj,
    "max",
    context.newFunction("max", (aH: QuickJSHandle, bH: QuickJSHandle) => {
      return toJsValOrArray(TA_HELPERS.max(toArgScalarOrSeries(aH), toArgScalarOrSeries(bH)));
    })
  );
  setPropAndDispose(
    context,
    taObj,
    "nz",
    context.newFunction("nz", (vH: QuickJSHandle, fbH?: QuickJSHandle) => {
      const fb = fbH && context.typeof(fbH) === "number" ? context.getNumber(fbH) : 0;
      return toJsValOrArray(TA_HELPERS.nz(toArgScalarOrSeries(vH), fb));
    })
  );

  setPropAndDispose(context, ctx, "ta", taObj);

  // Drawing-object helpers (new_line / new_box / new_label / vline / hline / new_circle / move / erase / erase_all)
  const QJS_NAMED_COLORS: Record<string, string> = {
    blue: "#3b82f6", white: "#ffffff", ink: "#17161a", red: "#ef4444", green: "#22c55e",
    yellow: "#f59e0b", purple: "#a855f7", gray: "#94a3b8", orange: "#fb923c", sky: "#6fa8ff",
    gold: "#ffb547", sand: "#c9b48a", rose: "#ff6a8c", mint: "#5fc9a8", violet: "#a08cff",
    cyan: "#06b6d4", pink: "#ec4899", teal: "#14b8a6", amber: "#f59e0b", black: "#09090b",
  };
  const qjsResolveColor = (raw: unknown, fallback = "#3b82f6"): string => {
    if (typeof raw !== "string" || !raw.trim()) return fallback;
    const key = raw.trim().toLowerCase();
    const mapped = QJS_NAMED_COLORS[key] ?? raw.trim();
    if (options?.theme === "light" && mapped.toLowerCase() === "#ffffff") return "#17161a";
    return mapped;
  };
  const qjsTimeOfBar = (barIdx: number): number => {
    const n = candles.length;
    if (!n || !Number.isFinite(barIdx)) return 0;
    const k = Math.round(barIdx);
    if (k >= 0 && k < n) return candles[k].time;
    const step = n > 1 ? Math.max(1000, candles[1].time - candles[0].time) : 60_000;
    return k < 0 ? candles[0].time + k * step : candles[n - 1].time + (k - n + 1) * step;
  };
  const qjsDumpArg = (h?: QuickJSHandle): any => {
    if (!h) return undefined;
    const t = context.typeof(h);
    if (t === "undefined") return undefined;
    if (t === "null") return null;
    if (t === "number") return context.getNumber(h);
    if (t === "string") return context.getString(h);
    if (t === "boolean") return context.dump(h);
    return context.dump(h);
  };
  const drawingsStore = options?.drawingsMap ?? new Map<number, Record<string, any>>();
  const perTypeIds: Record<string, number[]> = {
    line: [], box: [], label: [], vline: [], hline: [], circle: [],
  };
  let nextObjId = 1;
  const addDrawing = (obj: Record<string, any>): number => {
    const type = String(obj.type || "line");
    const q = (perTypeIds[type] ??= []);
    if (q.length >= 500) {
      const oldest = q.shift();
      if (oldest !== undefined) drawingsStore.delete(oldest);
    }
    const id = nextObjId++;
    const x1 = Math.round(Number(obj.x1 ?? 0));
    const x2 = Math.round(Number(obj.x2 ?? x1));
    drawingsStore.set(id, {
      ...obj,
      id,
      x1,
      x2,
      t1: qjsTimeOfBar(x1),
      t2: qjsTimeOfBar(x2),
    });
    q.push(id);
    return id;
  };

  const newLineFn = context.newFunction(
    "new_line",
    (x1H, y1H, x2H, y2H, colH, wH, stH, extH) => {
      const x1 = Number(qjsDumpArg(x1H) ?? 0);
      const y1 = Number(qjsDumpArg(y1H) ?? 0);
      const x2 = Number(qjsDumpArg(x2H) ?? x1);
      const y2 = Number(qjsDumpArg(y2H) ?? y1);
      const color = qjsResolveColor(qjsDumpArg(colH));
      const wRaw = qjsDumpArg(wH);
      const width = typeof wRaw === "number" && Number.isFinite(wRaw) ? Math.max(1, Math.min(4, Math.round(wRaw))) : 1;
      const stRaw = qjsDumpArg(stH);
      const style = stRaw === "dashed" || stRaw === "dotted" ? stRaw : "solid";
      const extRaw = qjsDumpArg(extH);
      const extend = extRaw === "right" || extRaw === "left" || extRaw === "both" ? extRaw : "none";
      const id = addDrawing({ type: "line", x1, y1, x2, y2, color, width, style, extend });
      return context.newNumber(id);
    }
  );
  const newBoxFn = context.newFunction(
    "new_box",
    (x1H, y1H, x2H, y2H, colH, fillH, textH) => {
      const x1 = Number(qjsDumpArg(x1H) ?? 0);
      const y1 = Number(qjsDumpArg(y1H) ?? 0);
      const x2 = Number(qjsDumpArg(x2H) ?? x1);
      const y2 = Number(qjsDumpArg(y2H) ?? y1);
      const color = qjsResolveColor(qjsDumpArg(colH));
      const fillArg = qjsDumpArg(fillH);
      const fill = typeof fillArg === "string" ? qjsResolveColor(fillArg) : `${color}33`;
      const textArg = qjsDumpArg(textH);
      const id = addDrawing({
        type: "box",
        x1,
        y1,
        x2,
        y2,
        color,
        fill,
        width: 1,
        style: "solid",
        extend: "none",
        ...(textArg !== undefined && textArg !== null ? { text: String(textArg) } : {}),
      });
      return context.newNumber(id);
    }
  );
  const newLabelFn = context.newFunction(
    "new_label",
    (xH, yH, textH, colH, whereH, textColH, sizeH) => {
      const x = Number(qjsDumpArg(xH) ?? 0);
      const y = Number(qjsDumpArg(yH) ?? 0);
      const textVal = qjsDumpArg(textH);
      const colArg = qjsDumpArg(colH);
      const whereArg = qjsDumpArg(whereH);
      const textColArg = qjsDumpArg(textColH);
      const sizeArg = qjsDumpArg(sizeH);
      const id = addDrawing({
        type: "label",
        x1: x,
        y1: y,
        x2: x,
        y2: y,
        text: textVal === null || textVal === undefined ? "" : String(textVal),
        color: colArg === null ? "#00000000" : qjsResolveColor(colArg),
        where: typeof whereArg === "string" ? whereArg : "center",
        ...(typeof textColArg === "string" ? { textColor: qjsResolveColor(textColArg, "#ffffff") } : {}),
        ...(typeof sizeArg === "string" ? { size: sizeArg } : {}),
        width: 1,
        style: "solid",
        extend: "none",
      });
      return context.newNumber(id);
    }
  );
  const vlineFn = context.newFunction("vline", (xH, textH, colH, stH, wH) => {
    const x = Number(qjsDumpArg(xH) ?? 0);
    const textArg = qjsDumpArg(textH);
    const color = qjsResolveColor(qjsDumpArg(colH));
    const stRaw = qjsDumpArg(stH);
    const style = stRaw === "dashed" || stRaw === "dotted" ? stRaw : "solid";
    const wRaw = qjsDumpArg(wH);
    const width = typeof wRaw === "number" && Number.isFinite(wRaw) ? Math.max(1, Math.min(4, Math.round(wRaw))) : 1;
    const id = addDrawing({
      type: "vline",
      x1: x,
      y1: 0,
      x2: x,
      y2: 0,
      ...(textArg !== undefined && textArg !== null ? { text: String(textArg) } : {}),
      color,
      style,
      width,
      extend: "both",
    });
    return context.newNumber(id);
  });
  const hlineFn = context.newFunction("hline", (yH, textH, colH, stH, wH, fromBarH) => {
    const y = Number(qjsDumpArg(yH) ?? 0);
    const textArg = qjsDumpArg(textH);
    const color = qjsResolveColor(qjsDumpArg(colH));
    const stRaw = qjsDumpArg(stH);
    const style = stRaw === "dashed" || stRaw === "dotted" ? stRaw : "solid";
    const wRaw = qjsDumpArg(wH);
    const width = typeof wRaw === "number" && Number.isFinite(wRaw) ? Math.max(1, Math.min(4, Math.round(wRaw))) : 1;
    const fromRaw = qjsDumpArg(fromBarH);
    const fromBar = typeof fromRaw === "number" && Number.isFinite(fromRaw) ? Math.round(fromRaw) : null;
    const id = addDrawing({
      type: "hline",
      x1: fromBar ?? 0,
      y1: y,
      x2: fromBar ?? 0,
      y2: y,
      ...(textArg !== undefined && textArg !== null ? { text: String(textArg) } : {}),
      color,
      style,
      width,
      extend: fromBar === null ? "both" : "right",
    });
    return context.newNumber(id);
  });
  const newCircleFn = context.newFunction("new_circle", (x1H, y1H, x2H, y2H, colH, fillH) => {
    const x1 = Number(qjsDumpArg(x1H) ?? 0);
    const y1 = Number(qjsDumpArg(y1H) ?? 0);
    const x2 = Number(qjsDumpArg(x2H) ?? x1);
    const y2 = Number(qjsDumpArg(y2H) ?? y1);
    const color = qjsResolveColor(qjsDumpArg(colH));
    const fillArg = qjsDumpArg(fillH);
    const id = addDrawing({
      type: "circle",
      x1,
      y1,
      x2,
      y2,
      color,
      ...(typeof fillArg === "string" ? { fill: qjsResolveColor(fillArg) } : {}),
      width: 1,
      style: "solid",
      extend: "none",
    });
    return context.newNumber(id);
  });
  const moveFn = context.newFunction("move", (idH, x1H, y1H, x2H, y2H) => {
    const id = qjsDumpArg(idH);
    const obj = typeof id === "number" ? drawingsStore.get(id) : undefined;
    if (!obj) return context.null;
    const x1 = qjsDumpArg(x1H);
    const y1 = qjsDumpArg(y1H);
    if (typeof x1 === "number") {
      obj.x1 = Math.round(x1);
      obj.t1 = qjsTimeOfBar(obj.x1);
    }
    if (typeof y1 === "number") obj.y1 = y1;
    const x2 = qjsDumpArg(x2H);
    const y2 = qjsDumpArg(y2H);
    if (x2 !== undefined || y2 !== undefined) {
      if (typeof x2 === "number") {
        obj.x2 = Math.round(x2);
        obj.t2 = qjsTimeOfBar(obj.x2);
      }
      if (typeof y2 === "number") obj.y2 = y2;
    } else if (obj.type === "label") {
      obj.x2 = obj.x1;
      obj.y2 = obj.y1;
      obj.t2 = obj.t1;
    }
    return context.newNumber(obj.id);
  });
  const eraseFn = context.newFunction("erase", (idOrArrH) => {
    const arg = qjsDumpArg(idOrArrH);
    const removeOne = (id: unknown) => {
      if (typeof id !== "number") return;
      const obj = drawingsStore.get(id);
      if (!obj) return;
      drawingsStore.delete(id);
      const q = perTypeIds[String(obj.type)] ?? [];
      const idx = q.indexOf(id);
      if (idx >= 0) q.splice(idx, 1);
    };
    if (Array.isArray(arg)) {
      for (const item of arg) removeOne(item);
    } else {
      removeOne(arg);
    }
    return context.null;
  });
  const eraseAllFn = context.newFunction("erase_all", (typeH) => {
    const t = qjsDumpArg(typeH);
    const keys = typeof t === "string" && t in perTypeIds ? [t] : Object.keys(perTypeIds);
    for (const k of keys) {
      for (const id of perTypeIds[k] ?? []) drawingsStore.delete(id);
      perTypeIds[k] = [];
    }
    return context.null;
  });

  context.setProp(ctx, "new_line", newLineFn);
  context.setProp(ctx, "newLine", newLineFn);
  context.setProp(ctx, "new_box", newBoxFn);
  context.setProp(ctx, "newBox", newBoxFn);
  context.setProp(ctx, "new_label", newLabelFn);
  context.setProp(ctx, "newLabel", newLabelFn);
  context.setProp(ctx, "vline", vlineFn);
  context.setProp(ctx, "hline", hlineFn);
  context.setProp(ctx, "new_circle", newCircleFn);
  context.setProp(ctx, "newCircle", newCircleFn);
  context.setProp(ctx, "move", moveFn);
  context.setProp(ctx, "erase", eraseFn);
  context.setProp(ctx, "erase_all", eraseAllFn);

  newLineFn.dispose();
  newBoxFn.dispose();
  newLabelFn.dispose();
  vlineFn.dispose();
  hlineFn.dispose();
  newCircleFn.dispose();
  moveFn.dispose();
  eraseFn.dispose();
  eraseAllFn.dispose();

  return ctx;
}

export async function runQuickJSSandbox(
  source: string,
  candles: QuickJSCtx["candles"],
  inputs: Record<string, number | string | boolean> = {},
  options?: { symbol?: string; otherCandles?: Record<string, QuickJSCandle[]>; theme?: "dark" | "light" }
): Promise<QuickJSSandboxOutput> {
  const qjs = await ensureQuickJSModule();

  let runtime: ReturnType<QuickJSWASMModule["newRuntime"]> | null = null;
  let context: QuickJSContext | null = null;
  let ctxHandle: QuickJSHandle | null = null;
  let calculateFn: QuickJSHandle | null = null;
  let resultHandle: QuickJSHandle | null = null;
  const logs: string[] = [];
  const drawingsMap = new Map<number, Record<string, any>>();

  try {
    runtime = qjs.newRuntime();
    runtime.setMemoryLimit(LIMITS.memory);
    runtime.setMaxStackSize(LIMITS.stack);
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + LIMITS.deadlineMs));

    context = runtime.newContext();
    ctxHandle = injectCtx(context, candles, inputs, { ...options, logs, drawingsMap });
    context.setProp(context.global, "ctx", ctxHandle);

    const wrappedSource = `
      "use strict";
      (function() {
        const new_line = ctx.new_line;
        const new_box = ctx.new_box;
        const new_label = ctx.new_label;
        const vline = ctx.vline;
        const hline = ctx.hline;
        const new_circle = ctx.new_circle;
        ${source}
        if (typeof calculate !== "function") {
          throw new Error("Define function calculate(ctx) { ... }");
        }
        return calculate;
      })()
    `;

    const calcResult = context.evalCode(wrappedSource);
    calculateFn = context.unwrapResult(calcResult);

    const callResult = context.callFunction(calculateFn, context.undefined, ctxHandle);
    resultHandle = context.unwrapResult(callResult);
    const jsResult = context.dump(resultHandle);

    if (!jsResult || typeof jsResult !== "object" || !Array.isArray(jsResult.series)) {
      throw new Error("Script must return { series, markers, alerts }");
    }

    const mergedDrawings = [
      ...Array.from(drawingsMap.values()),
      ...(Array.isArray(jsResult.drawings) ? jsResult.drawings : []),
    ];

    return {
      series: (jsResult.series ?? []).map((s: any) => ({
        name: String(s.name ?? "Series"),
        color: String(s.color ?? "#3b82f6"),
        width: Number(s.width ?? 2),
        ...(s.style === "solid" || s.style === "dashed" || s.style === "histogram" ? { style: s.style } : {}),
        ...(s.drawStyle === "line" || s.drawStyle === "columns" || s.drawStyle === "dots" || s.drawStyle === "area" || s.drawStyle === "steps"
          ? { drawStyle: s.drawStyle }
          : {}),
        values: Array.isArray(s.values) ? s.values : [],
        ...(Array.isArray(s.colors) ? { colors: s.colors } : {}),
      })),
      markers: Array.isArray(jsResult.markers) ? jsResult.markers : [],
      alerts: Array.isArray(jsResult.alerts) ? jsResult.alerts : [],
      ...(Array.isArray(jsResult.alertHistory) ? { alertHistory: jsResult.alertHistory } : {}),
      ...(Array.isArray(jsResult.levels) ? { levels: jsResult.levels } : {}),
      ...(mergedDrawings.length > 0 ? { drawings: mergedDrawings } : {}),
      ...(Array.isArray(jsResult.panels) ? { panels: jsResult.panels } : {}),
      ...(Array.isArray(jsResult.paintBars) ? { paintBars: jsResult.paintBars } : {}),
      ...(Array.isArray(jsResult.tables) ? { tables: jsResult.tables } : {}),
      ...(jsResult.info && typeof jsResult.info === "object" ? { info: jsResult.info } : {}),
      ...(logs.length > 0 ? { logs } : {}),
      ...(jsResult.strategy ? { strategy: jsResult.strategy } : {}),
    };
  } catch (err: any) {
    const rawMsg = String(err?.message || "");
    const lowerMsg = rawMsg.toLowerCase();
    const msg =
      lowerMsg.includes("memory") || lowerMsg.includes("stack") || lowerMsg.includes("out of memory")
        ? "Script exceeded resource limits"
        : lowerMsg.includes("interrupted") || err?.name === "InternalError"
          ? `Script exceeded ${LIMITS.deadlineMs}ms execution limit`
          : rawMsg || String(err);
    throw new Error(msg);
  } finally {
    if (resultHandle) {
      try {
        resultHandle.dispose();
      } catch {
        // ignore
      }
    }
    if (calculateFn) {
      try {
        calculateFn.dispose();
      } catch {
        // ignore
      }
    }
    if (ctxHandle) {
      try {
        ctxHandle.dispose();
      } catch {
        // ignore
      }
    }
    if (context) {
      try {
        context.dispose();
      } catch {
        // ignore
      }
    }
    if (runtime) {
      try {
        runtime.dispose();
      } catch {
        // ignore
      }
    }
  }
}
