// Binance Vision market-data types (shared between web and api)

export interface Kline {
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  closeTime: number;
  quoteVolume: number;
  trades: number;
  takerBuyBaseVolume: number;
  takerBuyQuoteVolume: number;
}

export interface Ticker24h {
  symbol: string;
  priceChange: string;
  priceChangePercent: string;
  weightedAvgPrice: string;
  prevClosePrice: string;
  lastPrice: string;
  lastQty: string;
  bidPrice: string;
  bidQty: string;
  askPrice: string;
  askQty: string;
  openPrice: string;
  highPrice: string;
  lowPrice: string;
  volume: string;
  quoteVolume: string;
  openTime: number;
  closeTime: number;
  firstId: number;
  lastId: number;
  count: number;
}

export interface MiniTicker {
  symbol: string;
  price: string;
  quantity: string;
}

export interface KlineChartPoint {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface BinanceInterval {
  value:
    | "1s"
    | "5s"
    | "10s"
    | "15s"
    | "30s"
    | "1m"
    | "3m"
    | "5m"
    | "15m"
    | "30m"
    | "1h"
    | "2h"
    | "4h"
    | "6h"
    | "8h"
    | "12h"
    | "1d"
    | "3d"
    | "1w"
    | "1M"
    | "1Y";
  label: string;
  seconds: number;
}

export const BINANCE_INTERVALS: BinanceInterval[] = [
  { value: "1s", label: "1s", seconds: 1 },
  { value: "5s", label: "5s", seconds: 5 },
  { value: "10s", label: "10s", seconds: 10 },
  { value: "15s", label: "15s", seconds: 15 },
  { value: "30s", label: "30s", seconds: 30 },
  { value: "1m", label: "1m", seconds: 60 },
  { value: "3m", label: "3m", seconds: 180 },
  { value: "5m", label: "5m", seconds: 300 },
  { value: "15m", label: "15m", seconds: 900 },
  { value: "30m", label: "30m", seconds: 1800 },
  { value: "1h", label: "1h", seconds: 3600 },
  { value: "2h", label: "2h", seconds: 7200 },
  { value: "4h", label: "4h", seconds: 14400 },
  { value: "6h", label: "6h", seconds: 21600 },
  { value: "8h", label: "8h", seconds: 28800 },
  { value: "12h", label: "12h", seconds: 43200 },
  { value: "1d", label: "1D", seconds: 86400 },
  { value: "3d", label: "3D", seconds: 259200 },
  { value: "1w", label: "1W", seconds: 604800 },
  { value: "1M", label: "1M", seconds: 2592000 },
  { value: "1Y", label: "1Y", seconds: 31536000 },
];

export const DEFAULT_INTERVAL: BinanceInterval = BINANCE_INTERVALS.find((i) => i.value === "1h") ?? BINANCE_INTERVALS[0];

export const BINANCE_REST_HOST = "https://data-api.binance.vision";
export const BINANCE_WS_HOST = "wss://data-stream.binance.vision";

export function toKlineChartPoint(raw: any[]): KlineChartPoint {
  return {
    time: Number(raw[0]),
    open: Number(raw[1]),
    high: Number(raw[2]),
    low: Number(raw[3]),
    close: Number(raw[4]),
    volume: Number(raw[5]),
  };
}

export function toBinanceKline(raw: any[]): Kline {
  return {
    openTime: Number(raw[0]),
    open: Number(raw[1]),
    high: Number(raw[2]),
    low: Number(raw[3]),
    close: Number(raw[4]),
    volume: Number(raw[5]),
    closeTime: Number(raw[6]),
    quoteVolume: Number(raw[7]),
    trades: Number(raw[8]),
    takerBuyBaseVolume: Number(raw[9]),
    takerBuyQuoteVolume: Number(raw[10]),
  };
}

export function normalizeIntervalForBinance(value: string): string {
  const mapping: Record<string, string> = {
    "1D": "1d",
    "1W": "1w",
    "1M": "1M",
  };
  return mapping[value] ?? value;
}

export const BINANCE_SUPPORTED_QUOTES = [
  "USDT",
  "USDC",
  "FDUSD",
  "BTC",
  "ETH",
  "BNB",
  "EUR",
  "TRY",
] as const;

export type BinanceQuoteAsset = (typeof BINANCE_SUPPORTED_QUOTES)[number];

export function splitBinanceSymbol(symbol: string): { base: string; quote: string } {
  const upper = symbol.toUpperCase();
  for (const q of BINANCE_SUPPORTED_QUOTES) {
    if (upper.length > q.length && upper.endsWith(q)) {
      return { base: upper.slice(0, -q.length), quote: q };
    }
  }
  return { base: upper, quote: "" };
}

export function isSupportedBinanceQuote(symbol: string): boolean {
  const upper = symbol.toUpperCase();
  return BINANCE_SUPPORTED_QUOTES.some((q) => upper.length > q.length && upper.endsWith(q));
}

export function filterSupportedBinanceTickers<T extends { symbol: string }>(tickers: T[]): T[] {
  return tickers.filter((t) => isSupportedBinanceQuote(t.symbol));
}

export function isUSDTQuote(symbol: string): boolean {
  return symbol.endsWith("USDT");
}

export function filterUSDT<T extends { symbol: string }>(tickers: T[]): T[] {
  return tickers.filter((t) => isUSDTQuote(t.symbol));
}

export interface TickerView {
  symbol: string;
  lastPrice: number;
  priceChange: number;
  priceChangePercent: number;
  highPrice: number;
  lowPrice: number;
  volume: number;
  quoteVolume: number;
}

export function toTickerView(t: Ticker24h): TickerView {
  return {
    symbol: t.symbol,
    lastPrice: Number(t.lastPrice),
    priceChange: Number(t.priceChange),
    priceChangePercent: Number(t.priceChangePercent),
    highPrice: Number(t.highPrice),
    lowPrice: Number(t.lowPrice),
    volume: Number(t.volume),
    quoteVolume: Number(t.quoteVolume),
  };
}
