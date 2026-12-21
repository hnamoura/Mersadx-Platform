import { parse } from "./parser";
import { check } from "./check";
import { formatError, type MersadScriptDiagnostic } from "./errors";
import { evaluate, type EvalResult, type Candle } from "./evaluator";

type ScriptRequest = {
  id: string;
  source: string;
  candles: Candle[];
  inputs: Record<string, number | string | boolean>;
  symbol?: string;
  otherCandles?: Record<string, Candle[]>;
  subCandles?: Candle[];
  theme?: "dark" | "light";
  locale?: "ar" | "en";
};

type ScriptResponse = {
  id: string;
  result?: EvalResult;
  error?: string;
  parseError?: string;
  diagnostics?: MersadScriptDiagnostic[];
  evalTimeMs: number;
};

self.onmessage = (e: MessageEvent<ScriptRequest>) => {
  const { id, source, candles, inputs, symbol, otherCandles, subCandles, theme, locale } = e.data;
  const start = Date.now();

  try {
    const def = parse(source);
    const diagnostics = check(def);
    const firstError = diagnostics.find((d) => d.severity === "error");
    if (firstError) {
      const msg = formatError(firstError, locale === "ar" ? "ar" : "en");
      const response: ScriptResponse = {
        id,
        error: msg,
        parseError: msg,
        diagnostics,
        evalTimeMs: Date.now() - start,
      };
      (self as unknown as any).postMessage(response);
      return;
    }
    const result = evaluate(def, candles, inputs, {
      symbol,
      otherCandles,
      subCandles,
      theme,
      locale: locale === "ar" ? "ar" : "en",
    });
    const response: ScriptResponse = {
      id,
      result,
      ...(diagnostics.length > 0 ? { diagnostics } : {}),
      evalTimeMs: Date.now() - start,
    };
    (self as unknown as any).postMessage(response);
  } catch (err: unknown) {
    const errMsg = err instanceof Error ? err.message : String(err);
    const response: ScriptResponse = {
      id,
      error: errMsg,
      parseError: errMsg,
      evalTimeMs: Date.now() - start,
    };
    (self as unknown as any).postMessage(response);
  }
};
