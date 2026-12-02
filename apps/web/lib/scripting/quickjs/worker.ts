// Pro JS Mode sandbox — quickjs-emscripten WASM VM running inside a Web Worker
// Hard resource limits: 16 MB heap, 512 KB stack, 1500 ms deadline, no host globals.

type QuickJSCtx = {
  candles: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>;
  inputs: Record<string, number | string | boolean>;
  ta: {
    ema: (values: number[], len: number) => number[];
    sma: (values: number[], len: number) => number[];
    rsi: (values: number[], len: number) => number[];
    atr: (candles: Array<{ high: number; low: number; close: number }>, len: number) => number[];
    stdev: (values: number[], len: number) => number[];
  };
};

type ScriptRequest = {
  id: string;
  source: string;
  candles: QuickJSCtx["candles"];
  inputs: Record<string, number | string | boolean>;
};

type ScriptResponse = {
  id: string;
  result?: {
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
  error?: string;
  evalTimeMs: number;
};

const LIMITS = {
  memory: 16 * 1024 * 1024,
  stack: 512 * 1024,
  deadlineMs: 1500,
};

// ── Pure TA helpers (no side effects, no host access) ──────────────────────

function ema(values: number[], len: number): number[] {
  const out: number[] = [];
  const k = 2 / (len + 1);
  let prev: number | null = null;
  for (const v of values) {
    prev = prev === null ? v : v * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function sma(values: number[], len: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) { out.push(0); continue; }
    let sum = 0;
    for (let j = 0; j < len; j++) sum += values[i - j];
    out.push(sum / len);
  }
  return out;
}

function rsi(values: number[], len: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < len) { out.push(50); continue; }
    let avgGain = 0; let avgLoss = 0;
    for (let j = 1; j <= len; j++) {
      const c = values[i - j + 1] - values[i - j];
      avgGain += c > 0 ? c : 0;
      avgLoss += c < 0 ? -c : 0;
    }
    avgGain /= len; avgLoss /= len;
    out.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss));
  }
  return out;
}

function atr(candles: Array<{ high: number; low: number; close: number }>, len: number): number[] {
  const out: number[] = [];
  const trs: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    let tr = c.high - c.low;
    if (i > 0) {
      const pc = candles[i - 1].close;
      tr = Math.max(tr, Math.abs(c.high - pc), Math.abs(c.low - pc));
    }
    trs.push(tr);
    if (i < len) { out.push(0); continue; }
    let sum = 0;
    for (let j = 0; j < len; j++) sum += trs[i - j];
    out.push(sum / len);
  }
  return out;
}

function stdev(values: number[], len: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) {
    if (i < len - 1) { out.push(0); continue; }
    let sum = 0;
    for (let j = 0; j < len; j++) sum += values[i - j];
    const mean = sum / len;
    let sq = 0;
    for (let j = 0; j < len; j++) sq += (values[i - j] - mean) ** 2;
    out.push(Math.sqrt(sq / len));
  }
  return out;
}

const TA_HELPERS = { ema, sma, rsi, atr, stdev };

// ── Lazy QuickJS runtime init ──────────────────────────────────────────────

let quickjs: any = null;
let quickjsInit: Promise<void> | null = null;

async function ensureQuickJS(): Promise<any> {
  if (quickjs) return quickjs;
  if (!quickjsInit) {
    quickjsInit = (async () => {
      const mod = await import("quickjs-emscripten");
      quickjs = await mod.getQuickJS();
      quickjs.setMemoryLimit(LIMITS.memory);
      quickjs.setMaxStackSize(LIMITS.stack);
    })();
  }
  await quickjsInit;
  return quickjs;
}

// ── Inject the read-only ctx object into the QuickJS context ───────────────

function injectCtx(context: any, candles: QuickJSCtx["candles"], inputs: Record<string, number | string | boolean>): any {
  const ctx = context.newObject();

  // ctx.candles — array of frozen candle objects
  const candlesArr = context.newArray();
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const candleObj = context.newObject();
    context.setProp(candleObj, "time", context.newNumber(c.time));
    context.setProp(candleObj, "open", context.newNumber(c.open));
    context.setProp(candleObj, "high", context.newNumber(c.high));
    context.setProp(candleObj, "low", context.newNumber(c.low));
    context.setProp(candleObj, "close", context.newNumber(c.close));
    context.setProp(candleObj, "volume", context.newNumber(c.volume));
    context.setProp(candlesArr, i, candleObj);
    candleObj.dispose();
  }
  context.setProp(ctx, "candles", candlesArr);
  candlesArr.dispose();

  // ctx.inputs — plain object (number | string | boolean values only)
  const inputsObj = context.newObject();
  for (const [key, val] of Object.entries(inputs)) {
    if (typeof val === "number") {
      context.setProp(inputsObj, key, context.newNumber(val));
    } else if (typeof val === "string") {
      context.setProp(inputsObj, key, context.newString(val));
    } else if (typeof val === "boolean") {
      context.setProp(inputsObj, key, val ? context.true : context.false);
    }
  }
  context.setProp(ctx, "inputs", inputsObj);
  inputsObj.dispose();

  // ctx.ta — pure TA helper functions wrapped as QuickJS functions
  const taObj = context.newObject();

  const wrapSeriesTA = (fn: (values: number[], len: number) => number[]) =>
    context.newFunction("ta_fn", (handles: any[]) => {
      const valuesHandle = handles[0];
      const lenHandle = handles[1];
      const len = context.getLength(valuesHandle) ?? 0;
      const values: number[] = [];
      for (let i = 0; i < len; i++) {
        const v = context.getProp(valuesHandle, i);
        values.push(context.getNumber(v));
        v.dispose();
      }
      const n = context.getNumber(lenHandle);
      const result = fn(values, n);
      const arr = context.newArray();
      for (let i = 0; i < result.length; i++) {
        context.setProp(arr, i, context.newNumber(result[i]));
      }
      return arr;
    });

  const wrapAtr = (fn: (candles: Array<{ high: number; low: number; close: number }>, len: number) => number[]) =>
    context.newFunction("ta_fn", (handles: any[]) => {
      const candlesHandle = handles[0];
      const lenHandle = handles[1];
      const len = context.getLength(candlesHandle) ?? 0;
      const cs: Array<{ high: number; low: number; close: number }> = [];
      for (let i = 0; i < len; i++) {
        const c = context.getProp(candlesHandle, i);
        cs.push({
          high: context.getNumber(context.getProp(c, "high")),
          low: context.getNumber(context.getProp(c, "low")),
          close: context.getNumber(context.getProp(c, "close")),
        });
        c.dispose();
      }
      const n = context.getNumber(lenHandle);
      const result = fn(cs, n);
      const arr = context.newArray();
      for (let i = 0; i < result.length; i++) {
        context.setProp(arr, i, context.newNumber(result[i]));
      }
      return arr;
    });

  context.setProp(taObj, "ema", wrapSeriesTA(TA_HELPERS.ema));
  context.setProp(taObj, "sma", wrapSeriesTA(TA_HELPERS.sma));
  context.setProp(taObj, "rsi", wrapSeriesTA(TA_HELPERS.rsi));
  context.setProp(taObj, "atr", wrapAtr(TA_HELPERS.atr));
  context.setProp(taObj, "stdev", wrapSeriesTA(TA_HELPERS.stdev));

  context.setProp(ctx, "ta", taObj);
  taObj.dispose();

  return ctx;
}

// Exported for testing
export { injectCtx, TA_HELPERS, LIMITS };

// ── Message handler ────────────────────────────────────────────────────────

self.onmessage = async (e: MessageEvent<ScriptRequest>) => {
  const { id, source, candles, inputs } = e.data;
  const start = Date.now();

  let runtime: any = null;
  let context: any = null;

  try {
    runtime = await ensureQuickJS();
    const { shouldInterruptAfterDeadline } = await import("quickjs-emscripten");

    // Per-execution deadline interrupt handler
    runtime.setInterruptHandler(shouldInterruptAfterDeadline(Date.now() + LIMITS.deadlineMs));

    // Isolated context per execution
    context = runtime.newContext();

    // Inject the read-only ctx (no window / fetch / localStorage / DOM)
    const ctxHandle = injectCtx(context, candles, inputs);
    context.setProp(context.global, "ctx", ctxHandle);
    ctxHandle.dispose();

    // Wrap user source: define calculate(ctx) and return the function
    const wrappedSource = `
      "use strict";
      (function() {
        ${source}
        return calculate;
      })()
    `;

    const calcResult = context.evalCode(wrappedSource);
    const calculateFn = context.unwrapResult(calcResult);

    // Re-inject ctx (the previous handle was disposed after setProp)
    const ctxHandle2 = injectCtx(context, candles, inputs);
    const callResult = context.callFunction(calculateFn, context.undefined, [ctxHandle2]);
    ctxHandle2.dispose();

    const resultHandle = context.unwrapResult(callResult);
    const jsResult = context.dump(resultHandle);
    resultHandle.dispose();
    calculateFn.dispose();

    // Validate shape
    if (!jsResult || typeof jsResult !== "object" || !Array.isArray(jsResult.series)) {
      throw new Error("Script must return { series, markers, alerts }");
    }

    (self as unknown as any).postMessage({
      id,
      result: jsResult,
      evalTimeMs: Date.now() - start,
    } as ScriptResponse);
  } catch (err: any) {
    const msg = err.message?.includes("interrupted") || err.name === "InternalError"
      ? `Script exceeded ${LIMITS.deadlineMs}ms execution limit`
      : err.message?.includes("memory") || err.message?.includes("stack")
        ? `Script exceeded resource limits`
        : err.message;

    (self as unknown as any).postMessage({
      id,
      error: msg,
      evalTimeMs: Date.now() - start,
    } as ScriptResponse);
  } finally {
    if (context) { try { context.dispose(); } catch { /* ignore */ } }
    // runtime is a shared singleton — do NOT dispose it here
  }
};
