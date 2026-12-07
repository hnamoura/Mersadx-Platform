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
  ta: {
    ema: (values: number[], len: number) => (number | null)[];
    sma: (values: number[], len: number) => (number | null)[];
    rsi: (values: number[], len: number) => (number | null)[];
    atr: (candles: Array<{ high: number; low: number; close: number }>, len: number) => (number | null)[];
    stdev: (values: number[], len: number) => (number | null)[];
  };
};

export type QuickJSSandboxOutput = {
  series: Array<{
    name: string;
    color: string;
    width: number;
    values: number[];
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
};

export const LIMITS = {
  memory: 16 * 1024 * 1024,
  stack: 512 * 1024,
  deadlineMs: 1500,
};

// ── Pure TA helpers (no side effects, no host access) ──────────────────────

function ema(values: number[], len: number): number[] {
  const n = Math.max(1, Math.round(len || 1));
  const out: number[] = [];
  const k = 2 / (n + 1);
  let prev: number | null = null;
  for (const v of values) {
    prev = prev === null ? v : v * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function sma(values: number[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 1));
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < n - 1) {
      out.push(null);
      continue;
    }
    let sum = 0;
    for (let j = 0; j < n; j++) sum += values[i - j];
    out.push(sum / n);
  }
  return out;
}

function rsi(values: number[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 14));
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < n) {
      out.push(null);
      continue;
    }
    let avgGain = 0;
    let avgLoss = 0;
    for (let j = 1; j <= n; j++) {
      const c = values[i - j + 1] - values[i - j];
      avgGain += c > 0 ? c : 0;
      avgLoss += c < 0 ? -c : 0;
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

function stdev(values: number[], len: number): (number | null)[] {
  const n = Math.max(1, Math.round(len || 20));
  const out: (number | null)[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < n - 1) {
      out.push(null);
      continue;
    }
    let sum = 0;
    for (let j = 0; j < n; j++) sum += values[i - j];
    const mean = sum / n;
    let sq = 0;
    for (let j = 0; j < n; j++) sq += (values[i - j] - mean) ** 2;
    out.push(Math.sqrt(sq / n));
  }
  return out;
}

export const TA_HELPERS = { ema, sma, rsi, atr, stdev };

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
  inputs: Record<string, number | string | boolean>
): QuickJSHandle {
  const ctx = context.newObject();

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

  const wrapSeriesTA = (fn: (values: number[], len: number) => (number | null)[]) =>
    context.newFunction("ta_fn", (valuesHandle: QuickJSHandle, lenHandle: QuickJSHandle) => {
      const len = valuesHandle ? (context.getLength(valuesHandle) ?? 0) : 0;
      const values: number[] = [];
      for (let i = 0; i < len; i++) {
        const v = context.getProp(valuesHandle, i);
        values.push(context.getNumber(v));
        v.dispose();
      }
      const n = lenHandle ? context.getNumber(lenHandle) : 14;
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
  setPropAndDispose(context, taObj, "rsi", wrapSeriesTA(TA_HELPERS.rsi));
  setPropAndDispose(context, taObj, "atr", wrapAtr(TA_HELPERS.atr));
  setPropAndDispose(context, taObj, "stdev", wrapSeriesTA(TA_HELPERS.stdev));

  setPropAndDispose(context, ctx, "ta", taObj);

  return ctx;
}

export async function runQuickJSSandbox(
  source: string,
  candles: QuickJSCtx["candles"],
  inputs: Record<string, number | string | boolean> = {}
): Promise<QuickJSSandboxOutput> {
  const qjs = await ensureQuickJSModule();

  let runtime: ReturnType<QuickJSWASMModule["newRuntime"]> | null = null;
  let context: QuickJSContext | null = null;
  let ctxHandle: QuickJSHandle | null = null;
  let calculateFn: QuickJSHandle | null = null;
  let resultHandle: QuickJSHandle | null = null;

  try {
    runtime = qjs.newRuntime();
    runtime.setMemoryLimit(LIMITS.memory);
    runtime.setMaxStackSize(LIMITS.stack);
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + LIMITS.deadlineMs));

    context = runtime.newContext();
    ctxHandle = injectCtx(context, candles, inputs);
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
      series: jsResult.series ?? [],
      markers: Array.isArray(jsResult.markers) ? jsResult.markers : [],
      alerts: Array.isArray(jsResult.alerts) ? jsResult.alerts : [],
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
