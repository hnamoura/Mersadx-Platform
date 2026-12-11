import { parse } from "./parser";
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
};

type ScriptResponse = {
  id: string;
  result?: EvalResult;
  error?: string;
  parseError?: string;
  evalTimeMs: number;
};

self.onmessage = (e: MessageEvent<ScriptRequest>) => {
  const { id, source, candles, inputs, symbol, otherCandles, subCandles, theme } = e.data;
  const start = Date.now();

  try {
    const def = parse(source);
    const result = evaluate(def, candles, inputs, { symbol, otherCandles, subCandles, theme });
    const response: ScriptResponse = {
      id,
      result,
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
