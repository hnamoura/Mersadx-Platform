import { parse } from "./parser";
import { evaluate, type EvalResult, type Candle } from "./evaluator";

type ScriptRequest = {
  id: string;
  source: string;
  candles: Candle[];
  inputs: Record<string, number | string | boolean>;
  symbol?: string;
  otherCandles?: Record<string, Candle[]>;
  theme?: "dark" | "light";
};

type ScriptResponse = {
  id: string;
  result?: EvalResult;
  error?: string;
  parseError?: string;
  evalTimeMs: number;
};

self.onmessage = (e: MessageEvent<ScriptRequest>) => {
  const { id, source, candles, inputs, symbol, otherCandles, theme } = e.data;
  const start = Date.now();

  try {
    const def = parse(source);
    const result = evaluate(def, candles, inputs, { symbol, otherCandles, theme });
    const response: ScriptResponse = {
      id,
      result,
      evalTimeMs: Date.now() - start,
    };
    (self as unknown as any).postMessage(response);
  } catch (err: any) {
    const response: ScriptResponse = {
      id,
      error: err.message,
      parseError: err.message,
      evalTimeMs: Date.now() - start,
    };
    (self as unknown as any).postMessage(response);
  }
};
