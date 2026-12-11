"use client";

import { fetchUnifiedKlineChartPoints } from "@/lib/market-data";
import type { Candle } from "@/lib/scripting/mersadscript/evaluator";
import { normalizeOtherScriptSymbol } from "@/lib/scripting/other-aliases";

const OTHER_CACHE_TTL_MS = 15_000;
const otherCache = new Map<string, { ts: number; bars: Candle[] }>();
const otherInflight = new Map<string, Promise<Candle[]>>();

async function fetchCachedOtherCandles(
  resolvedSym: string,
  timeframe: string,
  limit: number,
  cacheBucket?: number
): Promise<Candle[]> {
  const bucket = cacheBucket ?? Math.floor(Date.now() / OTHER_CACHE_TTL_MS);
  const key = `${resolvedSym}|${timeframe}|${limit}|${bucket}`;
  const hit = otherCache.get(key);
  if (hit && Date.now() - hit.ts < OTHER_CACHE_TTL_MS * 2) {
    return hit.bars;
  }
  const existingFlight = otherInflight.get(key);
  if (existingFlight) return existingFlight;

  const p = fetchUnifiedKlineChartPoints(resolvedSym, timeframe, limit)
    .then((bars) => {
      if (otherCache.size >= 64) {
        const firstKey = otherCache.keys().next().value;
        if (firstKey !== undefined) otherCache.delete(firstKey);
      }
      otherCache.set(key, { ts: Date.now(), bars });
      return bars;
    })
    .finally(() => {
      otherInflight.delete(key);
    });
  otherInflight.set(key, p);
  return p;
}

/** Load candles for any `other("...")`, `رمز_آخر("...")`, or `ctx.other("...")` calls in script source. */
export async function loadOtherCandlesForScript(
  source: string,
  timeframe: string,
  limit = 500,
  barBucket?: number
): Promise<Record<string, Candle[]>> {
  const safeLimit = Math.max(50, Math.min(20_000, Math.round(limit || 500)));
  const rawRefs = Array.from(
    new Set(
      Array.from(source.matchAll(/(?:other|رمز_آخر|ctx\.other)\(\s*["']([^"']+)["']/g))
        .map((m) => m[1].trim())
        .filter(Boolean)
    )
  ).slice(0, 6);

  const out: Record<string, Candle[]> = {};
  await Promise.all(
    rawRefs.map(async (rawSym) => {
      const resolved = normalizeOtherScriptSymbol(rawSym);
      if (!resolved) return;
      try {
        const bars = await fetchCachedOtherCandles(resolved, timeframe, safeLimit, barBucket);
        if (bars.length > 0) {
          out[resolved] = bars;
          out[rawSym] = bars;
          const upRaw = rawSym.toUpperCase();
          if (!/^(?:CG|GT):/i.test(rawSym)) {
            out[upRaw] = bars;
          }
        }
      } catch {
        // tolerate missing upstream cross-symbol feed cleanly
      }
    })
  );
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
