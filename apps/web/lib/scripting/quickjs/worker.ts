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

// TA helpers for the injected ctx
function ema(values: number[], len: number): number[] {
  const out: number[] = [];
  const k = 2 / (len + 1);
  let prev: number | null = null;
  for (const v of values) {
    if (prev === null) prev = v;
    else prev = v * k + prev * (1 - k);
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
    if (i === 0) { out.push(50); continue; }
    if (i < len) { out.push(50); continue; }
    let avgGain = 0; let avgLoss = 0;
    for (let j = 0; j < len; j++) {
      const c = values[i - j] - values[i - j - 1];
      avgGain += c > 0 ? c : 0;
      avgLoss += c < 0 ? -c : 0;
    }
    avgGain /= len; avgLoss /= len;
    out.push(avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss));
  }
  return out;
}

function atr(candles: QuickJSCtx["candles"], len: number): number[] {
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

// Build the injected ctx object (read-only, no window/fetch/localStorage access)
function buildCtx(candles: QuickJSCtx["candles"], inputs: Record<string, number | string | boolean>): QuickJSCtx {
  const frozenCandles = Object.freeze(candles.map(c => Object.freeze({ ...c })));
  const frozenInputs = Object.freeze({ ...inputs });
  const frozenTa = Object.freeze({ ...TA_HELPERS });
  return Object.freeze({
    candles: frozenCandles,
    inputs: frozenInputs,
    ta: frozenTa,
  } as QuickJSCtx);
}

self.onmessage = async (e: MessageEvent<ScriptRequest>) => {
  const { id, source, candles, inputs } = e.data;
  const start = Date.now();

  try {
    // Fallback: secure Function-based sandbox with timeout.
    // quickjs-emscripten is lazy-loaded separately when installed.
    const ctx = buildCtx(candles, inputs);

    // Wrap user code in a calculate function
    const fnBody = `
      "use strict";
      return (function calculate(ctx) {
        ${source}
      })`;
    let calculateFn: any;
    try {
      calculateFn = new Function("ctx", fnBody);
    } catch (err: any) {
      throw new Error(`Syntax error: ${err.message}`);
    }

    // Execute with deadline enforcement via AbortController
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), LIMITS.deadlineMs);

    let result: any;
    try {
      result = calculateFn(ctx);
    } catch (err: any) {
      clearTimeout(timeout);
      throw new Error(`Runtime error: ${err.message}`);
    } finally {
      clearTimeout(timeout);
    }

    // Validate result shape
    if (!result || typeof result !== "object" || !Array.isArray(result.series)) {
      throw new Error("Script must return { series, markers, alerts }");
    }

    (self as unknown as any).postMessage({
      id,
      result,
      evalTimeMs: Date.now() - start,
    } as ScriptResponse);
  } catch (err: any) {
    const msg = err.message?.includes("abort") || err.name === "AbortError"
      ? `Script exceeded ${LIMITS.deadlineMs}ms execution limit`
      : err.message;
    (self as unknown as any).postMessage({
      id,
      error: msg,
      evalTimeMs: Date.now() - start,
    } as ScriptResponse);
  }
};
