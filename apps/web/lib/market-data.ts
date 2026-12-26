"use client";

import {
  fetchKlines,
  parseSymbolDescriptor,
  type AssetClass,
  type Kline,
  type NonCryptoAssetClass,
} from "@mersadx/shared";
export type { Kline };
import { getApiBaseUrl, getAuthFetchHeaders } from "@/lib/api";
import type { CryptoDominanceSnapshot } from "@/lib/crypto-dominance";
import type { OHLCV } from "@/lib/orderflow-types";
export type { OHLCV, CryptoDominanceSnapshot };

export interface MarketCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  takerBuyVolume?: number;
  tradesCount?: number;
}

export interface KlineWithOrderflow extends Kline {
  hasRealOrderflow?: boolean;
  takerBuyVolume?: number;
  tradesCount?: number;
}

export interface MarketQuote {
  symbol: string;
  nameEn: string;
  nameAr: string;
  price: number;
  change: number;
  changePercent: number;
  high: number;
  low: number;
  volume: number;
  delayed: boolean;
  source?: string;
}

export interface MarketSearchResult {
  symbol: string;
  displaySymbol: string;
  nameEn: string;
  nameAr: string;
  assetClass: AssetClass;
  exchange: string;
  source: string;
  delayed: boolean;
  logoUrl?: string | null;
  price?: number | null;
  changePercent?: number | null;
}

export interface UnifiedKlinesResult {
  klines: Kline[];
  source: string;
  delayed: boolean;
  supportsWs: boolean;
}

export function marketApiBase(): string {
  return getApiBaseUrl();
}

/** Normalize UNIX seconds (10-digit) or milliseconds (13-digit) to epoch ms. */
export function toEpochMs(ts: number): number {
  if (!Number.isFinite(ts) || ts <= 0) return ts;
  return ts < 1e12 ? ts * 1000 : ts;
}

export interface IntroPreviewPayload {
  symbol: string;
  strip: Array<{
    symbol: string;
    label: string;
    price?: number | null;
    changePercent?: number | null;
    isPctMetric?: boolean;
    isBillions?: boolean;
  }>;
  candles: MarketCandle[];
  updatedAt?: number;
}

export async function fetchIntroPreview(symbol = "BTCUSDT", timeframe = "1h"): Promise<IntroPreviewPayload | null> {
  try {
    const qs = new URLSearchParams({
      symbol: symbol.trim().toUpperCase(),
      timeframe: timeframe.trim() || "1h",
    });
    const res = await fetch(`${marketApiBase()}/api/v1/market/intro-preview?${qs}`);
    if (!res.ok) return null;
    return (await res.json()) as IntroPreviewPayload;
  } catch {
    return null;
  }
}

const KLINE_FETCH_TIMEOUT_MS = 8_000;
const KLINE_FETCH_RETRIES = 2;

function isRetryableStatus(status: number): boolean {
  return status === 429 || status === 408 || (status >= 500 && status <= 599);
}

async function fetchWithKlineRetry(
  url: string,
  init: RequestInit = {},
  timeoutMs = KLINE_FETCH_TIMEOUT_MS,
  retries = KLINE_FETCH_RETRIES
): Promise<Response> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const parentSignal = init.signal;
    const onParentAbort = () => controller.abort();
    if (parentSignal) {
      if (parentSignal.aborted) {
        clearTimeout(timer);
        throw new DOMException("Aborted", "AbortError");
      }
      parentSignal.addEventListener("abort", onParentAbort, { once: true });
    }
    try {
      const res = await fetch(url, { ...init, signal: controller.signal });
      if (res.ok || !isRetryableStatus(res.status) || attempt >= retries) {
        return res;
      }
      // Consume/cancel body softly before retrying
      try {
        await res.body?.cancel?.();
      } catch {
        // ignore cancel errors
      }
      lastErr = new Error(`HTTP ${res.status} ${res.statusText}`);
    } catch (err) {
      if (parentSignal?.aborted) {
        throw err;
      }
      lastErr = err;
      if (attempt >= retries) {
        throw err;
      }
    } finally {
      clearTimeout(timer);
      if (parentSignal) {
        parentSignal.removeEventListener("abort", onParentAbort);
      }
    }
    const baseMs = attempt === 0 ? 350 : 900;
    const jitterMs = Math.floor(Math.random() * 150);
    await new Promise((resolve) => setTimeout(resolve, baseMs + jitterMs));
  }
  throw lastErr instanceof Error ? lastErr : new Error("Kline fetch failed");
}

// Fetch OHLCV from the FastAPI proxy (supports delayed markets, crypto indices,
// and keyless multi-exchange crypto fallback) with timeout and transient retry.
export async function fetchMarketOhlcv(
  symbol: string,
  interval: string,
  assetClass: AssetClass,
  endTime?: number
): Promise<MarketCandle[]> {
  const baseSym = symbol.split("#")[0].trim();
  const params: Record<string, string> = { symbol: baseSym, interval, asset_class: assetClass };
  if (typeof endTime === "number" && Number.isFinite(endTime) && endTime > 0) {
    params.end_time = String(Math.floor(endTime));
  }
  const qs = new URLSearchParams(params);
  const res = await fetchWithKlineRetry(`${marketApiBase()}/api/v1/market/ohlcv?${qs}`, {
    headers: await getAuthFetchHeaders(),
  });
  if (!res.ok) throw new Error(`Market proxy ${res.status} ${res.statusText}`);
  const data = await res.json();
  return ((data.candles ?? []) as MarketCandle[]).map((c) => ({
    ...c,
    timestamp: toEpochMs(Number(c.timestamp)),
  }));
}

export async function fetchCryptoIndicesQuotes(): Promise<MarketQuote[]> {
  try {
    const res = await fetch(`${marketApiBase()}/api/v1/market/crypto-indices/quotes`, {
      headers: await getAuthFetchHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.quotes) ? (data.quotes as MarketQuote[]) : [];
  } catch {
    return [];
  }
}

export async function fetchMarketSearch(
  q: string,
  kind: "all" | "crypto" | "traditional" = "all",
  limit = 24,
  signal?: AbortSignal
): Promise<MarketSearchResult[]> {
  try {
    const qs = new URLSearchParams({ q: q.trim(), kind, limit: String(limit) });
    const res = await fetch(`${marketApiBase()}/api/v1/market/search?${qs}`, {
      signal,
      headers: await getAuthFetchHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.results) ? (data.results as MarketSearchResult[]) : [];
  } catch {
    return [];
  }
}

/**
 * Unified candlestick loader routing live Binance Spot, Crypto Global Indices,
 * keyless Multi-Exchange Crypto (MEXC/Bybit/OKX/Gate/BinanceF/CoinGecko/GeckoTerminal),
 * and Yahoo Finance delayed equities/FX through one reliable path.
 */
export async function fetchUnifiedKlines(
  symbol: string,
  interval: string,
  limit = 500,
  endTime?: number
): Promise<UnifiedKlinesResult> {
  const desc = parseSymbolDescriptor(symbol);
  if (desc.sourceKind === "crypto_index") {
    const qsObj: Record<string, string> = {
      symbol: desc.canonical,
      interval,
      limit: String(Math.min(500, Math.max(50, limit))),
    };
    if (typeof endTime === "number" && Number.isFinite(endTime) && endTime > 0) {
      qsObj.end_time = String(Math.floor(endTime));
    }
    const qs = new URLSearchParams(qsObj);
    const res = await fetchWithKlineRetry(`${marketApiBase()}/api/v1/market/crypto-indices?${qs}`, {
      headers: await getAuthFetchHeaders(),
    });
    if (!res.ok) throw new Error(`Crypto index error ${res.status}`);
    const data = await res.json();
    const klines = ((data?.candles ?? []) as MarketCandle[]).map(marketCandleToKline);
    return { klines, source: "crypto_indices", delayed: false, supportsWs: false };
  }

  if (desc.sourceKind === "binance_spot") {
    try {
      const klines = endTime
        ? await fetchKlines(desc.symbolWithoutPrefix, interval, limit, endTime)
        : await fetchKlines(desc.symbolWithoutPrefix, interval, limit);
      if (klines.length > 0) {
        return { klines, source: "binance_spot", delayed: false, supportsWs: true };
      }
    } catch {
      // Pair not listed on Binance Vision Spot — transparently fall back to keyless MEXC/CEX/CG waterfall
    }
    const fallbackCandles = await fetchMarketOhlcv(desc.canonical, interval, "crypto", endTime);
    return {
      klines: fallbackCandles.map(marketCandleToKline),
      source: "crypto_proxy",
      delayed: false,
      supportsWs: false,
    };
  }

  if (desc.sourceKind === "crypto_proxy") {
    const candles = await fetchMarketOhlcv(desc.canonical, interval, "crypto", endTime);
    return {
      klines: candles.map(marketCandleToKline),
      source: "crypto_proxy",
      delayed: false,
      supportsWs: false,
    };
  }

  const candles = await fetchMarketOhlcv(
    desc.canonical,
    interval,
    desc.assetClass as NonCryptoAssetClass,
    endTime
  );
  return {
    klines: candles.map(marketCandleToKline),
    source: "delayed_proxy",
    delayed: true,
    supportsWs: false,
  };
}

export async function fetchMarketQuotes(
  assetClass: NonCryptoAssetClass
): Promise<MarketQuote[]> {
  const qs = new URLSearchParams({ asset_class: assetClass });
  const res = await fetch(`${marketApiBase()}/api/v1/market/quotes?${qs}`, {
    headers: await getAuthFetchHeaders(),
  });
  if (!res.ok) throw new Error(`Market proxy ${res.status} ${res.statusText}`);
  const data = await res.json();
  return (data.quotes ?? []) as MarketQuote[];
}

export interface GlobalCryptoStats {
  btcDominance: number | null;
  ethDominance: number | null;
  usdtDominance?: number | null;
  totalMarketCapUsd: number;
  marketCapChange24h: number | null;
  activeCryptos: number;
  basis?: "tv-top-125";
  source?: string;
  stale?: boolean;
  dominance?: CryptoDominanceSnapshot | null;
  fearGreed?: {
    value: number;
    classification: string;
    classificationAr?: string;
  };
}

export interface MarketNewsArticle {
  title: string;
  url: string;
  source: string;
  seendate: string;
  summary?: string;
  titleAr?: string;
  summaryAr?: string;
  nativeAr?: boolean;
  sentiment?: "bullish" | "bearish" | "neutral";
}

export interface MarketNewsPayload {
  articles: MarketNewsArticle[];
  translated?: boolean;
  translationUnavailable?: string;
}

export type DerivativesHistoryMetric = "oi" | "funding" | "ls";

export interface DerivativesHistoryPoint {
  time: number;
  value: number;
}

export interface DerivativesHistoryPayload {
  symbol: string;
  metric: DerivativesHistoryMetric;
  period: string;
  points: DerivativesHistoryPoint[];
}

export interface MacroGaugeEntry {
  value: number;
  changePct?: number | null;
}

export interface MacroGaugesPayload {
  gauges: {
    DXY: MacroGaugeEntry | null;
    "BTC.D": MacroGaugeEntry | null;
    TOTAL: MacroGaugeEntry | null;
  };
  updatedAt: number;
}

const CLIENT_DOMINANCE_TTL_MS = 60_000;
let _clientDominanceCache: { data: CryptoDominanceSnapshot; fetchedAt: number } | null = null;
let _clientDominanceInFlight: Promise<CryptoDominanceSnapshot | null> | null = null;

/**
 * Shared client-side Top-125 crypto dominance fetcher with 60s TTL cache and
 * in-flight deduplication so sidebar, macro strip, and chart footer share one request.
 */
export async function fetchCryptoDominance(options?: {
  force?: boolean;
}): Promise<CryptoDominanceSnapshot | null> {
  const now = Date.now();
  if (
    !options?.force &&
    _clientDominanceCache &&
    now - _clientDominanceCache.fetchedAt < CLIENT_DOMINANCE_TTL_MS
  ) {
    return _clientDominanceCache.data;
  }
  if (_clientDominanceInFlight) {
    return _clientDominanceInFlight;
  }
  _clientDominanceInFlight = (async () => {
    try {
      const res = await fetch("/api/market/dominance");
      if (!res.ok) return _clientDominanceCache?.data ?? null;
      const data = (await res.json()) as CryptoDominanceSnapshot;
      if (!data || data.basis !== "tv-top-125" || !Number.isFinite(data.totalUsd) || data.totalUsd <= 0) {
        return _clientDominanceCache?.data ?? null;
      }
      _clientDominanceCache = { data, fetchedAt: Date.now() };
      return data;
    } catch {
      return _clientDominanceCache?.data ?? null;
    } finally {
      _clientDominanceInFlight = null;
    }
  })();
  return _clientDominanceInFlight;
}

export async function fetchGlobalCrypto(): Promise<GlobalCryptoStats> {
  // Primary: unified Next.js server-cached Top-125 endpoint (fixes stale/missing ETH.D)
  try {
    const res = await fetch(`/api/market/global`);
    if (res.ok) return (await res.json()) as GlobalCryptoStats;
  } catch {
    // fallback to backend global endpoint cleanly
  }
  const backendRes = await fetch(`${marketApiBase()}/api/v1/market/global`, {
    headers: await getAuthFetchHeaders(),
  });
  if (!backendRes.ok) throw new Error(`Global proxy ${backendRes.status}`);
  return (await backendRes.json()) as GlobalCryptoStats;
}

export async function fetchMarketMacro(): Promise<MacroGaugesPayload | null> {
  try {
    const res = await fetch(`${marketApiBase()}/api/v1/market/macro`, {
      headers: await getAuthFetchHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as MacroGaugesPayload;
  } catch {
    return null;
  }
}

export async function fetchDerivativesHistory(
  symbol: string,
  metric: DerivativesHistoryMetric,
  period = "1h",
  limit = 160,
  signal?: AbortSignal
): Promise<DerivativesHistoryPayload> {
  const qs = new URLSearchParams({
    symbol: symbol.toUpperCase(),
    metric,
    period,
    limit: String(limit),
  });
  const res = await fetch(`${marketApiBase()}/api/v1/market/derivatives/history?${qs}`, {
    headers: await getAuthFetchHeaders(),
    signal,
  });
  if (!res.ok) throw new Error(`Derivatives history ${res.status}`);
  return (await res.json()) as DerivativesHistoryPayload;
}

function normalizeNewsAssetClass(assetClass?: string): string | undefined {
  if (!assetClass) return undefined;
  const low = assetClass.trim().toLowerCase();
  if (low === "tadawul") return "sa";
  if (low === "egx") return "eg";
  if (low === "indices") return "index";
  return low || undefined;
}

export async function fetchMarketNewsPayload(
  query?: string,
  lang: "en" | "ar" = "en",
  assetClass?: string
): Promise<MarketNewsPayload> {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (lang === "ar") params.set("lang", "ar");
  const normClass = normalizeNewsAssetClass(assetClass);
  if (normClass) params.set("asset_class", normClass);
  const qs = params.toString() ? `?${params.toString()}` : "";
  try {
    const bRes = await fetch(`${marketApiBase()}/api/v1/market/news${qs}`, {
      headers: await getAuthFetchHeaders(),
    });
    if (bRes.ok) {
      const bData = await bRes.json();
      if (Array.isArray(bData?.articles) && bData.articles.length > 0) {
        return {
          articles: bData.articles as MarketNewsArticle[],
          translated: Boolean(bData.translated),
          translationUnavailable:
            typeof bData.translationUnavailable === "string"
              ? bData.translationUnavailable
              : undefined,
        };
      }
    }
  } catch {
    // fallback cleanly
  }
  const fallbackParams = new URLSearchParams();
  if (query) fallbackParams.set("q", query);
  if (lang === "ar") fallbackParams.set("lang", "ar");
  if (normClass) fallbackParams.set("asset_class", normClass);
  const fallbackQs = fallbackParams.toString() ? `?${fallbackParams.toString()}` : "";
  const res = await fetch(`/api/market/news${fallbackQs}`);
  if (!res.ok) throw new Error(`News proxy ${res.status}`);
  const data = await res.json();
  const articles = (data.articles ?? []) as MarketNewsArticle[];
  const hasNativeOrTranslatedAr =
    lang === "ar" &&
    articles.some((a) => Boolean(a.nativeAr || a.titleAr || /[\u0600-\u06FF]/.test(a.title || "")));
  const hasUntranslatedEn =
    lang === "ar" &&
    articles.some((a) => !a.nativeAr && !a.titleAr && !/[\u0600-\u06FF]/.test(a.title || ""));
  return {
    articles,
    translated: Boolean(data.translated) || hasNativeOrTranslatedAr,
    translationUnavailable:
      lang === "ar" && hasUntranslatedEn && !hasNativeOrTranslatedAr ? "unconfigured" : undefined,
  };
}

export async function fetchMarketNews(
  query?: string,
  lang: "en" | "ar" = "en",
  assetClass?: string
): Promise<MarketNewsArticle[]> {
  const payload = await fetchMarketNewsPayload(query, lang, assetClass);
  return payload.articles;
}

export async function fetchMarketDerivatives(): Promise<{
  rows: import("@mersadx/shared").DerivativesRow[];
  updatedAt?: number;
}> {
  const res = await fetch(`${marketApiBase()}/api/v1/market/derivatives`, {
    headers: await getAuthFetchHeaders(),
  });
  if (!res.ok) throw new Error(`Derivatives ${res.status}`);
  return (await res.json()) as { rows: import("@mersadx/shared").DerivativesRow[]; updatedAt?: number };
}

export async function fetchFearGreed(): Promise<{
  current: import("@mersadx/shared").FearGreedPoint;
  history: import("@mersadx/shared").FearGreedPoint[];
} | null> {
  try {
    const res = await fetch(`${marketApiBase()}/api/v1/market/fear-greed`, {
      headers: await getAuthFetchHeaders(),
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function fetchMarketHeatmap(
  timeframe: "1h" | "4h" | "24h" | "7d" = "24h",
  limit = 60
): Promise<import("@mersadx/shared").MarketHeatmapItem[]> {
  const qs = new URLSearchParams({ timeframe, limit: String(limit) });
  const res = await fetch(`${marketApiBase()}/api/v1/market/heatmap?${qs}`, {
    headers: await getAuthFetchHeaders(),
  });
  if (!res.ok) throw new Error(`Heatmap ${res.status}`);
  const data = await res.json();
  return (data?.items ?? []) as import("@mersadx/shared").MarketHeatmapItem[];
}

export async function fetchMarketCorrelation(
  symbols: string[],
  days = 30
): Promise<import("@mersadx/shared").CorrelationMatrixPayload> {
  const qs = new URLSearchParams({ symbols: symbols.join(","), days: String(days) });
  const res = await fetch(`${marketApiBase()}/api/v1/market/correlation?${qs}`, {
    headers: await getAuthFetchHeaders(),
  });
  if (!res.ok) throw new Error(`Correlation ${res.status}`);
  return (await res.json()) as import("@mersadx/shared").CorrelationMatrixPayload;
}

export interface MarketFundamentals {
  symbol: string;
  name: string;
  marketCap?: number | null;
  trailingPE?: number | null;
  forwardPE?: number | null;
  dividendYield?: number | null;
  totalRevenue?: number | null;
  profitMargins?: number | null;
  trailingEps?: number | null;
  sharesOutstanding?: number | null;
  nextEarningsDate?: string | null;
}

export interface LiveMacroEvent {
  id: string;
  currency: string;
  titleEn: string;
  titleAr: string;
  impact: "high" | "medium" | "low";
  dateMs: number;
  forecast?: string;
  previous?: string;
  actual?: string;
}

export async function fetchMarketFundamentals(symbol: string): Promise<MarketFundamentals | null> {
  try {
    const qs = new URLSearchParams({ symbol: symbol.trim().toUpperCase() });
    const res = await fetch(`${marketApiBase()}/api/v1/market/fundamentals?${qs}`, {
      headers: await getAuthFetchHeaders(),
    });
    if (!res.ok) return null;
    return (await res.json()) as MarketFundamentals;
  } catch {
    return null;
  }
}

const QUOTE_429_BACKOFF_MS = 15_000;
let quoteBackoffUntilMs = 0;

export function isDocumentHidden(): boolean {
  return typeof document !== "undefined" && document.hidden === true;
}

function isQuoteBackedOff(): boolean {
  return Date.now() < quoteBackoffUntilMs;
}

function noteQuote429(): void {
  quoteBackoffUntilMs = Date.now() + QUOTE_429_BACKOFF_MS;
}

export async function fetchMarketQuoteSingle(
  symbol: string,
  assetClass?: AssetClass
): Promise<MarketQuote | null> {
  if (isQuoteBackedOff()) return null;
  try {
    const clean = symbol.split("#")[0].trim();
    const params: Record<string, string> = { symbol: clean };
    if (assetClass) params.asset_class = assetClass;
    const qs = new URLSearchParams(params);
    const res = await fetch(`${marketApiBase()}/api/v1/market/quote-one?${qs}`, {
      headers: await getAuthFetchHeaders(),
    });
    if (res.status === 429) {
      noteQuote429();
      return null;
    }
    if (!res.ok) return null;
    return (await res.json()) as MarketQuote;
  } catch {
    return null;
  }
}

export async function fetchMarketQuotesBatch(
  symbols: string[],
  assetClass?: AssetClass
): Promise<Record<string, MarketQuote>> {
  if (isQuoteBackedOff()) return {};
  const unique = Array.from(
    new Set(symbols.map((s) => s.split("#")[0].trim()).filter(Boolean))
  ).slice(0, 60);
  if (unique.length === 0) return {};

  try {
    const params: Record<string, string> = { symbols: unique.join(",") };
    if (assetClass) params.asset_class = assetClass;
    const qs = new URLSearchParams(params);
    const res = await fetch(`${marketApiBase()}/api/v1/market/quotes-batch?${qs}`, {
      headers: await getAuthFetchHeaders(),
    });
    if (res.status === 429) {
      noteQuote429();
      return {};
    }
    if (res.ok) {
      const data = (await res.json()) as { quotes?: Record<string, MarketQuote> };
      return data?.quotes && typeof data.quotes === "object" ? data.quotes : {};
    }
    if (res.status !== 404) {
      return {};
    }
  } catch {
    // Graceful fallback below only when batch endpoint is unreachable/404
  }

  // Graceful fallback to quote-one for small batches only
  const out: Record<string, MarketQuote> = {};
  const fallbackTargets = unique.slice(0, 6);
  await Promise.all(
    fallbackTargets.map(async (sym) => {
      const q = await fetchMarketQuoteSingle(sym, assetClass);
      if (q) out[sym] = q;
    })
  );
  return out;
}

export async function fetchMarketCalendar(): Promise<LiveMacroEvent[]> {
  try {
    const res = await fetch(`${marketApiBase()}/api/v1/market/calendar`, {
      headers: await getAuthFetchHeaders(),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return Array.isArray(data?.events) ? (data.events as LiveMacroEvent[]) : [];
  } catch {
    return [];
  }
}

export async function fetchUnifiedKlineChartPoints(
  symbol: string,
  interval: string,
  limit = 500,
  endTime?: number
): Promise<Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }>> {
  const { klines } = await fetchUnifiedKlines(symbol, interval, limit, endTime);
  return klines.map((k) => ({
    time: k.openTime,
    open: k.open,
    high: k.high,
    low: k.low,
    close: k.close,
    volume: k.volume,
  }));
}

export async function fetchUnifiedQuote(symbol: string): Promise<{ price: number; pct: number } | null> {
  const desc = parseSymbolDescriptor(symbol);
  const q = await fetchMarketQuoteSingle(
    desc.canonical,
    desc.isCryptoIndex ? "indices" : desc.assetClass
  );
  if (!q || !Number.isFinite(q.price)) return null;
  return { price: q.price, pct: q.changePercent };
}

export function computePricePrecision(price: number | undefined, symbol: string): number {
  const desc = parseSymbolDescriptor(symbol);
  if (desc.isCryptoIndex) return 2;
  if (desc.assetClass === "forex") return symbol.toUpperCase().includes("JPY") ? 3 : 5;
  if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) {
    return desc.delayed ? 4 : 2;
  }
  const abs = Math.abs(price);
  if (abs >= 100) return 2;
  if (abs >= 1) return 4;
  if (abs >= 0.01) return 4;
  return Math.min(10, Math.max(5, Math.ceil(-Math.log10(abs)) + 3));
}

// Adapt a delayed/proxy market candle into the Kline shape used by the chart pipeline.
// Never fabricate takerBuyBaseVolume/trades as real orderflow: mark hasRealOrderflow: false
// unless the candle explicitly provides real exchange takerBuyVolume.
export function marketCandleToKline(c: MarketCandle): KlineWithOrderflow {
  const tsMs = toEpochMs(Number(c.timestamp));
  const hasRealTaker =
    typeof c.takerBuyVolume === "number" && Number.isFinite(c.takerBuyVolume);
  const hasRealTrades =
    typeof c.tradesCount === "number" && Number.isFinite(c.tradesCount);
  return {
    openTime: tsMs,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
    closeTime: tsMs,
    quoteVolume: 0,
    trades: hasRealTrades ? c.tradesCount! : 0,
    takerBuyBaseVolume: hasRealTaker ? c.takerBuyVolume! : 0,
    takerBuyQuoteVolume: 0,
    hasRealOrderflow: hasRealTaker,
    ...(hasRealTaker ? { takerBuyVolume: c.takerBuyVolume } : {}),
    ...(hasRealTrades ? { tradesCount: c.tradesCount } : {}),
  };
}