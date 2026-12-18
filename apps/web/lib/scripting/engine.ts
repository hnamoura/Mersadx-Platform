import type { Candle, EvalResult } from "./mersadscript/evaluator";
import type { MersadScriptDiagnostic } from "./mersadscript/errors";

export type ScriptLanguage = "mersadscript" | "js_wasm";

export interface ScriptEngineOptions {
  candles: Candle[];
  inputs: Record<string, number | string | boolean>;
  symbol?: string;
  otherCandles?: Record<string, Candle[]>;
  subCandles?: Candle[];
  theme?: "dark" | "light";
  locale?: "ar" | "en";
}

export interface ScriptRunResult {
  ok: boolean;
  result?: EvalResult;
  error?: string;
  diagnostics?: MersadScriptDiagnostic[];
  evalTimeMs: number;
}

type PendingRequest = {
  resolve: (v: ScriptRunResult) => void;
  timer: ReturnType<typeof setTimeout>;
};

const WORKER_TIMEOUT_MS = 12000;

abstract class BaseWorkerEngine {
  protected worker: Worker | null = null;
  protected pending = new Map<string, PendingRequest>();

  protected abstract createWorker(): Worker;
  protected abstract prefix(): string;

  protected ensureWorker(): Worker | null {
    if (typeof window === "undefined") return null;
    if (this.worker) return this.worker;
    try {
      const w = this.createWorker();
      w.onmessage = (e: MessageEvent) => {
        const { id, result, error, parseError, diagnostics, evalTimeMs } = e.data ?? {};
        const p = this.pending.get(id);
        if (!p) return;
        clearTimeout(p.timer);
        this.pending.delete(id);
        if (error || parseError) {
          p.resolve({ ok: false, error: error || parseError, diagnostics, evalTimeMs: evalTimeMs ?? 0 });
        } else {
          p.resolve({ ok: true, result: result as EvalResult, diagnostics, evalTimeMs: evalTimeMs ?? 0 });
        }
      };
      w.onerror = (e: ErrorEvent) => {
        const msg = e?.message || "Worker execution error";
        for (const [id, p] of this.pending.entries()) {
          clearTimeout(p.timer);
          p.resolve({ ok: false, error: msg, evalTimeMs: 0 });
          this.pending.delete(id);
        }
        w.terminate();
        this.worker = null;
      };
      w.onmessageerror = () => {
        for (const [id, p] of this.pending.entries()) {
          clearTimeout(p.timer);
          p.resolve({ ok: false, error: "Worker message serialization failed", evalTimeMs: 0 });
          this.pending.delete(id);
        }
      };
      this.worker = w;
      return w;
    } catch {
      return null;
    }
  }

  async run(source: string, opts: ScriptEngineOptions): Promise<ScriptRunResult> {
    const worker = this.ensureWorker();
    if (!worker) {
      return { ok: false, error: "Web Worker not supported", evalTimeMs: 0 };
    }
    const id = `${this.prefix()}-${Date.now()}-${Math.random().toString(36).slice(2)}`;
    return new Promise<ScriptRunResult>((resolve) => {
      const timer = setTimeout(() => {
        const p = this.pending.get(id);
        if (!p) return;
        this.pending.delete(id);
        this.worker?.terminate();
        this.worker = null;
        for (const [otherId, otherP] of this.pending.entries()) {
          clearTimeout(otherP.timer);
          this.pending.delete(otherId);
          otherP.resolve({ ok: false, error: "Script worker reset after timeout", evalTimeMs: WORKER_TIMEOUT_MS });
        }
        resolve({ ok: false, error: "Script worker timed out", evalTimeMs: WORKER_TIMEOUT_MS });
      }, WORKER_TIMEOUT_MS);
      this.pending.set(id, { resolve, timer });
      worker.postMessage({
        id,
        source,
        candles: opts.candles,
        inputs: opts.inputs,
        symbol: opts.symbol,
        otherCandles: opts.otherCandles,
        subCandles: opts.subCandles,
        theme: opts.theme,
        locale: opts.locale,
      });
    });
  }

  terminate() {
    for (const [id, p] of this.pending.entries()) {
      clearTimeout(p.timer);
      p.resolve({ ok: false, error: "Worker terminated", evalTimeMs: 0 });
      this.pending.delete(id);
    }
    this.worker?.terminate();
    this.worker = null;
  }
}

class MersadScriptEngine extends BaseWorkerEngine {
  protected createWorker(): Worker {
    return new Worker(new URL("./mersadscript/worker.ts", import.meta.url));
  }
  protected prefix(): string {
    return "ms";
  }
}

class QuickJSEngine extends BaseWorkerEngine {
  protected createWorker(): Worker {
    return new Worker(new URL("./quickjs/worker.ts", import.meta.url));
  }
  protected prefix(): string {
    return "qjs";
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
