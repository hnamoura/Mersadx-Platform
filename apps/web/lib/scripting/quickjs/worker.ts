import { runQuickJSSandbox, type QuickJSCandle, type QuickJSSandboxOutput } from "./sandbox";

type ScriptRequest = {
  id: string;
  source: string;
  candles: QuickJSCandle[];
  inputs: Record<string, number | string | boolean>;
  symbol?: string;
  otherCandles?: Record<string, QuickJSCandle[]>;
  theme?: "dark" | "light";
};

type ScriptResponse = {
  id: string;
  result?: QuickJSSandboxOutput;
  error?: string;
  evalTimeMs: number;
};

self.onmessage = async (e: MessageEvent<ScriptRequest>) => {
  const { id, source, candles, inputs, symbol, otherCandles, theme } = e.data;
  const start = Date.now();
  try {
    const result = await runQuickJSSandbox(source, candles, inputs ?? {}, { symbol, otherCandles, theme });
    (self as unknown as { postMessage: (msg: ScriptResponse) => void }).postMessage({
      id,
      result,
      evalTimeMs: Date.now() - start,
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    (self as unknown as { postMessage: (msg: ScriptResponse) => void }).postMessage({
      id,
      error: message,
      evalTimeMs: Date.now() - start,
    });
  }
};
