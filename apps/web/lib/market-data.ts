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
  return (data.candles ?? []) as MarketCandle[];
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

// Adapt a delayed market candle into the Kline shape used by the chart pipeline.
export function marketCandleToKline(c: MarketCandle): Kline {
  return {
    openTime: c.timestamp,
    open: c.open,
    high: c.high,
    low: c.low,
    close: c.close,
    volume: c.volume,
    closeTime: c.timestamp,
    quoteVolume: 0,
    trades: 0,
    takerBuyBaseVolume: 0,
    takerBuyQuoteVolume: 0,
  };
}