import {
  BINANCE_REST_HOST,
  BINANCE_WS_HOST,
  Kline,
  Ticker24h,
  toBinanceKline,
  normalizeIntervalForBinance,
} from "./binance";

export const BINANCE_API_KEY = typeof process !== "undefined" && process.env
  ? (process.env.NEXT_PUBLIC_BINANCE_API_KEY ?? undefined)
  : undefined;

const HEADERS: Record<string, string> = BINANCE_API_KEY ? { "X-MBX-APIKEY": BINANCE_API_KEY } : {};

const fetchJson = async (path: string): Promise<unknown> => {
  const res = await fetch(`${BINANCE_REST_HOST}${path}`, {
    headers: HEADERS,
  });
  if (!res.ok) throw new Error(`Binance Vision ${res.status} ${res.statusText}`);
  return res.json();
};

export const fetchKlines = async (
  symbol: string,
  interval: string,
  limit = 500,
  endTime?: number
): Promise<Kline[]> => {
  const qs = new URLSearchParams({
    symbol,
    interval: normalizeIntervalForBinance(interval),
    limit: String(limit),
  });
  if (endTime) qs.set("endTime", String(endTime));
  const raw: any[][] = (await fetchJson(`/api/v3/klines?${qs}`)) as any[][];
  return raw.map(toBinanceKline);
};

export const fetchKlineChartPoints = async (
  symbol: string,
  interval: string,
  limit = 500,
  endTime?: number
) => {
  const klines = await fetchKlines(symbol, interval, limit, endTime);
  return klines.map((k) => ({
    time: k.openTime,
    open: k.open,
    high: k.high,
    low: k.low,
    close: k.close,
    volume: k.volume,
  }));
};

export const fetch24hTicker = async (symbol?: string): Promise<Ticker24h[]> => {
  const qs = symbol ? `?symbol=${symbol}` : "";
  const raw: any[] = (await fetchJson(`/api/v3/ticker/24hr${qs}`)) as any[];
  return raw.map((r) => ({
    symbol: r.symbol,
    priceChange: r.priceChange,
    priceChangePercent: r.priceChangePercent,
    weightedAvgPrice: r.weightedAvgPrice,
    prevClosePrice: r.prevClosePrice,
    lastPrice: r.lastPrice,
    lastQty: r.lastQty,
    bidPrice: r.bidPrice,
    bidQty: r.bidQty,
    askPrice: r.askPrice,
    askQty: r.askQty,
    openPrice: r.openPrice,
    highPrice: r.highPrice,
    lowPrice: r.lowPrice,
    volume: r.volume,
    quoteVolume: r.quoteVolume,
    openTime: Number(r.openTime),
    closeTime: Number(r.closeTime),
    firstId: Number(r.firstId),
    lastId: Number(r.lastId),
    count: Number(r.count),
  }));
};

export const klineWsUrl = (symbol: string, interval: string): string => {
  const norm = normalizeIntervalForBinance(interval);
  return `${BINANCE_WS_HOST}/ws/${symbol.toLowerCase()}@kline_${norm}`;
};

export const combinedMiniTickerWsUrl = (symbols: string[]): string => {
  const streams = symbols.map((s) => `${s.toLowerCase()}@miniTicker`).join("/");
  return `${BINANCE_WS_HOST}/stream?streams=${streams}`;
};

export const allMiniTickerWsUrl = (): string => {
  return `${BINANCE_WS_HOST}/ws/!miniTicker@arr`;
};

export type KlineWsMessage = {
  e: "kline";
  E: number;
  s: string;
  k: {
    t: number;
    T: number;
    s: string;
    i: string;
    f: number;
    L: number;
    o: string;
    h: string;
    l: string;
    c: string;
    v: string;
    n: number;
    x: boolean;
    q: string;
    V: string;
    Q: string;
    B: string;
  };
};

export type MiniTickerWsMessage = {
  e: "24hrTicker";
  E: number;
  s: string;
  c: string;
};

export const parseKlineWsMessage = (msg: KlineWsMessage): Kline => {
  const k = msg.k;
  return {
    openTime: k.t,
    open: Number(k.o),
    high: Number(k.h),
    low: Number(k.l),
    close: Number(k.c),
    volume: Number(k.v),
    closeTime: k.T,
    quoteVolume: Number(k.q),
    trades: k.n,
    takerBuyBaseVolume: Number(k.V),
    takerBuyQuoteVolume: Number(k.Q),
  };
};
