"use client";

import { fetchUnifiedKlineChartPoints } from "@/lib/market-data";
import type { Candle } from "@/lib/scripting/mersadscript/evaluator";
import { parse } from "@/lib/scripting/mersadscript/parser";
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

export function extractOtherSymbolRefs(
  source: string,
  inputs?: Record<string, number | string | boolean>
): string[] {
  const refs = new Set<string>();
  for (const m of source.matchAll(/(?:other|رمز_آخر|ctx\.other)\(\s*["']([^"']+)["']/g)) {
    const sym = m[1].trim();
    if (sym) refs.add(sym);
  }

  let parsedDefaults: Map<string, string> | null = null;
  const getParsedDefaults = () => {
    if (parsedDefaults) return parsedDefaults;
    parsedDefaults = new Map<string, string>();
    try {
      const def = parse(source);
      for (const inp of def.inputs) {
        if (typeof inp.default === "string" && inp.default.trim()) {
          parsedDefaults.set(inp.key, inp.default.trim());
        }
      }
    } catch {
      // ignore parse errors for JS scripts or incomplete code
    }
    return parsedDefaults;
  };

  for (const m of source.matchAll(
    /(?:other|رمز_آخر|ctx\.other)\(\s*(?:ctx\.inputs\.)?([a-zA-Z_\u0600-\u06FF][a-zA-Z0-9_\u0600-\u06FF]*)(?:\s*(?:\?\?|\|\|)\s*["']([^"']+)["'])?/g
  )) {
    const ident = m[1];
    const overrideVal = inputs?.[ident];
    if (typeof overrideVal === "string" && overrideVal.trim()) {
      refs.add(overrideVal.trim());
      continue;
    }
    if (m[2]?.trim()) {
      refs.add(m[2].trim());
      continue;
    }
    const inputDefVal = getParsedDefaults().get(ident);
    if (inputDefVal) {
      refs.add(inputDefVal);
      continue;
    }
    const escaped = ident.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const assignMatch = new RegExp(
      `(?:let|متغير|const|var|input(?:\\s+\\w+)?|مدخل(?:\\s+\\w+)?)\\s+${escaped}\\s*=\\s*["']([^"']+)["']`
    ).exec(source);
    if (assignMatch?.[1]?.trim()) {
      refs.add(assignMatch[1].trim());
    }
  }

  return Array.from(refs).slice(0, 6);
}

/** Load candles for pre-extracted `other()` symbol references (including private runtime scripts). */
export async function loadOtherCandlesByRefs(
  rawRefs: string[],
  timeframe: string,
  limit = 500,
  barBucket?: number,
  inputs?: Record<string, number | string | boolean>
): Promise<Record<string, Candle[]>> {
  const safeLimit = Math.max(50, Math.min(20_000, Math.round(limit || 500)));
  const resolvedRefs = Array.from(
    new Set(
      rawRefs
        .map((r) => {
          if (r.startsWith("input:")) {
            const key = r.slice(6);
            const val = inputs?.[key];
            return typeof val === "string" ? val.trim() : "";
          }
          return r.trim();
        })
        .filter(Boolean)
    )
  ).slice(0, 6);

  const out: Record<string, Candle[]> = {};
  await Promise.all(
    resolvedRefs.map(async (rawSym) => {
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

/** Load candles for any `other("...")`, `رمز_آخر("...")`, or `ctx.other("...")` calls in script source. */
export async function loadOtherCandlesForScript(
  source: string,
  timeframe: string,
  limit = 500,
  barBucket?: number,
  inputs?: Record<string, number | string | boolean>
): Promise<Record<string, Candle[]>> {
  const rawRefs = extractOtherSymbolRefs(source, inputs);
  return loadOtherCandlesByRefs(rawRefs, timeframe, limit, barBucket, inputs);
}

/** Load candles for primary symbol supporting Binance Spot, Crypto Indices, Multi-Exchange Crypto, and Yahoo feeds. */
export async function loadCandlesForScript(
  symbol: string,
  timeframe: string,
  limit = 500
): Promise<Candle[]> {
  return fetchUnifiedKlineChartPoints(symbol, timeframe, limit);
}
