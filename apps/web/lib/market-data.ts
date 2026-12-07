"use client";

import type { Kline } from "@mersadx/shared";
import type { NonCryptoAssetClass } from "@mersadx/shared";
import { getApiBaseUrl } from "@/lib/api";

export interface MarketCandle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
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
  delayed: true;
}

export function marketApiBase(): string {
  return getApiBaseUrl();
}

/** Normalize UNIX seconds (10-digit) or milliseconds (13-digit) to epoch ms. */
export function toEpochMs(ts: number): number {
  if (!Number.isFinite(ts) || ts <= 0) return ts;
  return ts < 1e12 ? ts * 1000 : ts;
}

// Fetch delayed OHLCV for a non-crypto symbol from the Render FastAPI proxy.
// The proxy has no server-side pagination, so `endTime` is accepted for parity
// but ignored (the full cached window is returned).
export async function fetchMarketOhlcv(
  symbol: string,
  interval: string,
  assetClass: NonCryptoAssetClass,
  _endTime?: number
): Promise<MarketCandle[]> {
  const qs = new URLSearchParams({ symbol, interval, asset_class: assetClass });
  const res = await fetch(`${marketApiBase()}/api/v1/market/ohlcv?${qs}`);
  if (!res.ok) throw new Error(`Market proxy ${res.status} ${res.statusText}`);
  const data = await res.json();
  return ((data.candles ?? []) as MarketCandle[]).map((c) => ({
    ...c,
    timestamp: toEpochMs(Number(c.timestamp)),
  }));
}

export async function fetchMarketQuotes(
  assetClass: NonCryptoAssetClass
): Promise<MarketQuote[]> {
  const qs = new URLSearchParams({ asset_class: assetClass });
  const res = await fetch(`${marketApiBase()}/api/v1/market/quotes?${qs}`);
  if (!res.ok) throw new Error(`Market proxy ${res.status} ${res.statusText}`);
  const data = await res.json();
  return (data.quotes ?? []) as MarketQuote[];
}

export interface GlobalCryptoStats {
  btcDominance: number;
  ethDominance: number;
  totalMarketCapUsd: number;
  marketCapChange24h: number;
  activeCryptos: number;
}

export interface MarketNewsArticle {
  title: string;
  url: string;
  source: string;
  seendate: string;
}

export async function fetchGlobalCrypto(): Promise<GlobalCryptoStats> {
  const res = await fetch(`${marketApiBase()}/api/v1/market/global`);
  if (!res.ok) throw new Error(`Global proxy ${res.status}`);
  return (await res.json()) as GlobalCryptoStats;
}

export async function fetchMarketNews(query?: string): Promise<MarketNewsArticle[]> {
  const qs = query ? `?${new URLSearchParams({ q: query })}` : "";
  const res = await fetch(`${marketApiBase()}/api/v1/market/news${qs}`);
  if (!res.ok) throw new Error(`News proxy ${res.status}`);
  const data = await res.json();
  return (data.articles ?? []) as MarketNewsArticle[];
}

// Adapt a delayed market candle into the Kline shape used by the chart pipeline.
export function marketCandleToKline(c: MarketCandle): Kline {
  const tsMs = toEpochMs(Number(c.timestamp));
  return {
    openTime: tsMs,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
    closeTime: tsMs,
    quoteVolume: 0,
    trades: 0,
    takerBuyBaseVolume: 0,
    takerBuyQuoteVolume: 0,
  };
}