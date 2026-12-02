import type { Candle, EvalResult } from "./mersadscript/evaluator";

export type ScriptLanguage = "mersadscript" | "js_wasm";

export interface ScriptEngineOptions {
  candles: Candle[];
  inputs: Record<string, number | string | boolean>;
}

export interface ScriptRunResult {
  ok: boolean;
  result?: EvalResult;
  error?: string;
  evalTimeMs: number;
}

class MersadScriptEngine {
  private worker: Worker | null = null;
  private pending = new Map<string, { resolve: (v: ScriptRunResult) => void; reject: (e: Error) => void }>();

  constructor() {
    if (typeof window === "undefined") return;
    try {
      this.worker = new Worker(
        new URL("./mersadscript/worker.ts", import.meta.url),
        { type: "module" }
      );
      this.worker.onmessage = (e: MessageEvent) => {
        const { id, result, error, parseError, evalTimeMs } = e.data;
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        if (error || parseError) {
          p.resolve({ ok: false, error: error || parseError, evalTimeMs });
        } else {
          p.resolve({ ok: true, result, evalTimeMs });
        }
      };
      this.worker.onerror = (e) => {
        for (const p of this.pending.values()) {
          p.reject(new Error(e.message));
        }
        this.pending.clear();
      };
    } catch {
      // Worker not supported
    }
  }

  async run(source: string, opts: ScriptEngineOptions): Promise<ScriptRunResult> {
    if (!this.worker) {
      return { ok: false, error: "Web Worker not supported", evalTimeMs: 0 };
    }
    const id = `ms-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise<ScriptRunResult>((resolve) => {
      this.pending.set(id, { resolve, reject: () => {} });
      this.worker!.postMessage({ id, source, candles: opts.candles, inputs: opts.inputs });
    });
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
  }
}

class QuickJSEngine {
  private worker: Worker | null = null;
  private pending = new Map<string, { resolve: (v: ScriptRunResult) => void; reject: (e: Error) => void }>();

  constructor() {
    if (typeof window === "undefined") return;
    try {
      this.worker = new Worker(
        new URL("./quickjs/worker.ts", import.meta.url),
        { type: "module" }
      );
      this.worker.onmessage = (e: MessageEvent) => {
        const { id, result, error, evalTimeMs } = e.data;
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        if (error) {
          p.resolve({ ok: false, error, evalTimeMs });
        } else {
          p.resolve({ ok: true, result: result as unknown as EvalResult, evalTimeMs });
        }
      };
      this.worker.onerror = (e) => {
        for (const p of this.pending.values()) {
          p.reject(new Error(e.message));
        }
        this.pending.clear();
      };
    } catch {
      // Worker not supported
    }
  }

  async run(source: string, opts: ScriptEngineOptions): Promise<ScriptRunResult> {
    if (!this.worker) {
      return { ok: false, error: "Web Worker not supported", evalTimeMs: 0 };
    }
    const id = `qjs-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise<ScriptRunResult>((resolve) => {
      this.pending.set(id, { resolve, reject: () => {} });
      this.worker!.postMessage({ id, source, candles: opts.candles, inputs: opts.inputs });
    });
  }

  terminate() {
    this.worker?.terminate();
    this.worker = null;
  }
}

export class ScriptEngine {
  private mersadScript: MersadScriptEngine;
  private quickjs: QuickJSEngine;

  constructor() {
    this.mersadScript = new MersadScriptEngine();
    this.quickjs = new QuickJSEngine();
  }

  async run(language: ScriptLanguage, source: string, opts: ScriptEngineOptions): Promise<ScriptRunResult> {
    if (language === "mersadscript") {
      return this.mersadScript.run(source, opts);
    }
    return this.quickjs.run(source, opts);
  }

  terminate() {
    this.mersadScript.terminate();
    this.quickjs.terminate();
  }
}

export const scriptEngine = new ScriptEngine();
