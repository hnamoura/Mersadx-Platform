"use client";

import {
  fetchKlineChartPoints,
  detectAssetClass,
  isDelayedSymbol,
  type NonCryptoAssetClass,
} from "@mersadx/shared";
import { fetchMarketOhlcv } from "@/lib/market-data";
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
      if (isDelayedSymbol(sym)) {
        const cls = detectAssetClass(sym);
        if (cls !== "crypto") {
          const rows = await fetchMarketOhlcv(sym, timeframe, cls as NonCryptoAssetClass);
          out[sym] = rows.map((r) => ({
            time: r.timestamp,
            open: r.open,
            high: r.high,
            low: r.low,
            close: r.close,
            volume: r.volume,
          }));
        }
      } else {
        out[sym] = await fetchKlineChartPoints(sym, timeframe, 500);
      }
    } catch {
      // tolerate missing upstream cross-symbol feed cleanly
    }
  }
  return out;
}

/** Load candles for primary symbol supporting both live crypto and delayed market feeds. */
export async function loadCandlesForScript(
  symbol: string,
  timeframe: string,
  limit = 500
): Promise<Candle[]> {
  if (isDelayedSymbol(symbol)) {
    const cls = detectAssetClass(symbol);
    if (cls !== "crypto") {
      const rows = await fetchMarketOhlcv(symbol, timeframe, cls as NonCryptoAssetClass);
      return rows.map((r) => ({
        time: r.timestamp,
        open: r.open,
        high: r.high,
        low: r.low,
        close: r.close,
        volume: r.volume,
      }));
    }
  }
  return fetchKlineChartPoints(symbol, timeframe, limit);
}
