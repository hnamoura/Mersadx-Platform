"use client";

import { fetchUnifiedKlineChartPoints } from "@/lib/market-data";
import type { Candle } from "@/lib/scripting/mersadscript/evaluator";

/** Load candles for any `other("SYMBOL", ...)` or `ctx.other("SYMBOL", ...)` calls in script source. */
export async function loadOtherCandlesForScript(
  source: string,
  timeframe: string
): Promise<Record<string, Candle[]>> {
  const refs = Array.from(
    new Set(
      Array.from(source.matchAll(/(?:other|ctx\.other)\(\s*["']([^"']+)["']/g))
        .map((m) => m[1].trim().toUpperCase())
        .filter(Boolean)
    )
  );
  const out: Record<string, Candle[]> = {};
  for (const sym of refs) {
    try {
      out[sym] = await fetchUnifiedKlineChartPoints(sym, timeframe, 500);
    } catch {
      // tolerate missing upstream cross-symbol feed cleanly
    }
  }
  return out;
}

/** Load candles for primary symbol supporting Binance Spot, Crypto Indices, Multi-Exchange Crypto, and Yahoo feeds. */
export async function loadCandlesForScript(
  symbol: string,
  timeframe: string,
  limit = 500
): Promise<Candle[]> {
  return fetchUnifiedKlineChartPoints(symbol, timeframe, limit);
}
