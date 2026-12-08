// Pro JS Mode sandbox — quickjs-emscripten WASM VM
// Hard resource limits: 16 MB heap, 512 KB stack, 1500 ms deadline, no host globals.

import type { QuickJSContext, QuickJSHandle, QuickJSSyncVariant, QuickJSWASMModule } from "quickjs-emscripten";
import { newQuickJSWASMModuleFromVariant, newVariant, shouldInterruptAfterDeadline } from "quickjs-emscripten";
import { QuickJSFFI } from "@jitl/quickjs-wasmfile-release-sync/ffi";
import QuickJSRaw from "@jitl/quickjs-wasmfile-release-sync/emscripten-module";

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
    crossup: (a: (number | null)[], b: (number | null)[]) => boolean[];
    crossdown: (a: (number | null)[], b: (number | null)[]) => boolean[];
  };
};

export type QuickJSSandboxOutput = {
  series: Array<{
    name: string;
    color: string;
    width: number;
    style?: "solid" | "dashed" | "histogram";
    values: (number | null)[];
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
  }>;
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

function crossup(a: (number | null)[], b: (number | null)[]): boolean[] {
  return a.map((va, i) => {
    if (i === 0) return false;
    const vb = b[i];
    const pa = a[i - 1];
    const pb = b[i - 1];
    return va !== null && vb !== null && pa !== null && pb !== null && pa <= pb && va > vb;
  });
}

function crossdown(a: (number | null)[], b: (number | null)[]): boolean[] {
  return a.map((va, i) => {
    if (i === 0) return false;
    const vb = b[i];
    const pa = a[i - 1];
    const pb = b[i - 1];
    return va !== null && vb !== null && pa !== null && pb !== null && pa >= pb && va < vb;
  });
}

export const TA_HELPERS = { ema, sma, wma, hma, rsi, atr, stdev, change, roc, highest, lowest, crossup, crossdown };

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
  if (
    !isNodeRuntime &&
    typeof self !== "undefined" &&
    typeof self.location?.origin === "string" &&
    self.location.origin !== "null" &&
    self.location.origin.startsWith("http")
  ) {
    return newVariant(baseVariant, {
      wasmLocation: `${self.location.origin}/wasm/quickjs-emscripten.wasm`,
    });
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
  options?: { symbol?: string; otherCandles?: Record<string, QuickJSCandle[]>; logs?: string[] }
): QuickJSHandle {
  const ctx = context.newObject();

  setPropAndDispose(context, ctx, "symbol", context.newString(options?.symbol ?? "BTCUSDT"));

  const readNullableSeries = (handle: QuickJSHandle): (number | null)[] => {
    const len = handle ? (context.getLength(handle) ?? 0) : 0;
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
    "other",
    context.newFunction("other", (symH: QuickJSHandle, fieldH?: QuickJSHandle) => {
      const sym = String(symH ? context.dump(symH) : "").toUpperCase();
      const field = (fieldH ? String(context.dump(fieldH)) : "close") as "open" | "high" | "low" | "close" | "volume";
      const src = options?.otherCandles?.[sym];
      const arr = context.newArray();
      for (let i = 0; i < candles.length; i++) {
        const m = src?.find((x) => x.time >= candles[i].time) ?? src?.[Math.min(i, (src?.length ?? 1) - 1)];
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

  const wrapSeriesTA = (fn: (values: (number | null)[], len: number) => (number | null)[]) =>
    context.newFunction("ta_fn", (valuesHandle: QuickJSHandle, lenHandle: QuickJSHandle) => {
      const values = readNullableSeries(valuesHandle);
      const n = lenHandle && context.typeof(lenHandle) === "number" ? context.getNumber(lenHandle) : 14;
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

  const wrapCrossTA = (fn: (a: (number | null)[], b: (number | null)[]) => boolean[]) =>
    context.newFunction("ta_cross", (aH: QuickJSHandle, bH: QuickJSHandle) => {
      const a = readNullableSeries(aH);
      const b = readNullableSeries(bH);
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
      const len = candlesHandle ? (context.getLength(candlesHandle) ?? 0) : 0;
      const cs: Array<{ high: number; low: number; close: number }> = [];
      for (let i = 0; i < len; i++) {
        const c = context.getProp(candlesHandle, i);
        const hiH = context.getProp(c, "high");
        const loH = context.getProp(c, "low");
        const clH = context.getProp(c, "close");
        cs.push({
          high: context.getNumber(hiH),
          low: context.getNumber(loH),
          close: context.getNumber(clH),
        });
        hiH.dispose();
        loH.dispose();
        clH.dispose();
        c.dispose();
      }
      const n = lenHandle ? context.getNumber(lenHandle) : 14;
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

  setPropAndDispose(context, taObj, "ema", wrapSeriesTA(TA_HELPERS.ema));
  setPropAndDispose(context, taObj, "sma", wrapSeriesTA(TA_HELPERS.sma));
  setPropAndDispose(context, taObj, "wma", wrapSeriesTA(TA_HELPERS.wma));
  setPropAndDispose(context, taObj, "hma", wrapSeriesTA(TA_HELPERS.hma));
  setPropAndDispose(context, taObj, "rsi", wrapSeriesTA(TA_HELPERS.rsi));
  setPropAndDispose(context, taObj, "atr", wrapAtr(TA_HELPERS.atr));
  setPropAndDispose(context, taObj, "stdev", wrapSeriesTA(TA_HELPERS.stdev));
  setPropAndDispose(context, taObj, "change", wrapSeriesTA(TA_HELPERS.change));
  setPropAndDispose(context, taObj, "roc", wrapSeriesTA(TA_HELPERS.roc));
  setPropAndDispose(context, taObj, "highest", wrapSeriesTA(TA_HELPERS.highest));
  setPropAndDispose(context, taObj, "lowest", wrapSeriesTA(TA_HELPERS.lowest));
  setPropAndDispose(context, taObj, "crossup", wrapCrossTA(TA_HELPERS.crossup));
  setPropAndDispose(context, taObj, "crossdown", wrapCrossTA(TA_HELPERS.crossdown));

  setPropAndDispose(context, ctx, "ta", taObj);

  return ctx;
}

export async function runQuickJSSandbox(
  source: string,
  candles: QuickJSCtx["candles"],
  inputs: Record<string, number | string | boolean> = {},
  options?: { symbol?: string; otherCandles?: Record<string, QuickJSCandle[]> }
): Promise<QuickJSSandboxOutput> {
  const qjs = await ensureQuickJSModule();

  let runtime: ReturnType<QuickJSWASMModule["newRuntime"]> | null = null;
  let context: QuickJSContext | null = null;
  let ctxHandle: QuickJSHandle | null = null;
  let calculateFn: QuickJSHandle | null = null;
  let resultHandle: QuickJSHandle | null = null;
  const logs: string[] = [];

  try {
    runtime = qjs.newRuntime();
    runtime.setMemoryLimit(LIMITS.memory);
    runtime.setMaxStackSize(LIMITS.stack);
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + LIMITS.deadlineMs));

    context = runtime.newContext();
    ctxHandle = injectCtx(context, candles, inputs, { ...options, logs });
    context.setProp(context.global, "ctx", ctxHandle);

    const wrappedSource = `
      "use strict";
      (function() {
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

    return {
      series: (jsResult.series ?? []).map((s: any) => ({
        name: String(s.name ?? "Series"),
        color: String(s.color ?? "#3b82f6"),
        width: Number(s.width ?? 2),
        ...(s.style === "solid" || s.style === "dashed" || s.style === "histogram" ? { style: s.style } : {}),
        values: Array.isArray(s.values) ? s.values : [],
      })),
      markers: Array.isArray(jsResult.markers) ? jsResult.markers : [],
      alerts: Array.isArray(jsResult.alerts) ? jsResult.alerts : [],
      ...(logs.length > 0 ? { logs } : {}),
      ...(jsResult.strategy ? { strategy: jsResult.strategy } : {}),
    };
  } catch (err: any) {
    const msg =
      err?.message?.includes("interrupted") || err?.name === "InternalError"
        ? `Script exceeded ${LIMITS.deadlineMs}ms execution limit`
        : err?.message?.includes("memory") || err?.message?.includes("stack")
          ? "Script exceeded resource limits"
          : err?.message || String(err);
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
