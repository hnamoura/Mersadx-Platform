import {
  BINANCE_REST_HOST,
  BINANCE_WS_HOST,
  Kline,
  Ticker24h,
  toBinanceKline,
  normalizeIntervalForBinance,
} from "./binance";

const normalizeBinanceSymbol = (symbol: string): string => {
  const idx = symbol.indexOf("#");
  const stripped = (idx >= 0 ? symbol.slice(0, idx) : symbol).trim().toUpperCase();
  return stripped.startsWith("BINANCE:") ? stripped.slice("BINANCE:".length) : stripped;
};

export const BINANCE_API_KEY = typeof process !== "undefined" && process.env
  ? (process.env.NEXT_PUBLIC_BINANCE_API_KEY ?? undefined)
  : undefined;

const HEADERS: Record<string, string> = BINANCE_API_KEY ? { "X-MBX-APIKEY": BINANCE_API_KEY } : {};

const BINANCE_FETCH_TIMEOUT_MS = 6_000;

const fetchJson = async (path: string): Promise<unknown> => {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), BINANCE_FETCH_TIMEOUT_MS);
  try {
    const res = await fetch(`${BINANCE_REST_HOST}${path}`, {
      headers: HEADERS,
      signal: controller.signal,
    });
    if (!res.ok) throw new Error(`Binance Vision ${res.status} ${res.statusText}`);
    return res.json();
  } finally {
    clearTimeout(timer);
  }
};

const SUB_MINUTE_MS: Record<string, number> = {
  "5s": 5_000,
  "10s": 10_000,
  "15s": 15_000,
  "30s": 30_000,
};

function aggregateKlinesByBucket(klines: Kline[], bucketKeyFn: (openTime: number) => number, bucketDurationMs: number): Kline[] {
  const buckets = new Map<number, Kline>();
  for (const k of klines) {
    const key = bucketKeyFn(k.openTime);
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        ...k,
        openTime: key,
        closeTime: key + bucketDurationMs - 1,
      });
    } else {
      existing.high = Math.max(existing.high, k.high);
      existing.low = Math.min(existing.low, k.low);
      existing.close = k.close;
      existing.volume += k.volume;
      existing.quoteVolume += k.quoteVolume;
      existing.trades += k.trades;
      existing.takerBuyBaseVolume += k.takerBuyBaseVolume;
      existing.takerBuyQuoteVolume += k.takerBuyQuoteVolume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.openTime - b.openTime);
}

export const fetchKlines = async (
  symbol: string,
  interval: string,
  limit = 500,
  endTime?: number
): Promise<Kline[]> => {
  const cleanSym = normalizeBinanceSymbol(symbol);
  const norm = normalizeIntervalForBinance(interval);
  if (SUB_MINUTE_MS[norm]) {
    const stepMs = SUB_MINUTE_MS[norm];
    const mult = Math.round(stepMs / 1000);
    const needed1s = Math.min(5000, Math.max(limit * mult, 300));
    const all1s: Kline[] = [];
    let cursorEnd = endTime;
    while (all1s.length < needed1s) {
      const batchSize = Math.min(1000, needed1s - all1s.length);
      const batch = await fetchKlines(cleanSym, "1s", batchSize, cursorEnd);
      if (batch.length === 0) break;
      all1s.unshift(...batch);
      if (batch.length < batchSize) break;
      const earliest = batch[0]?.openTime;
      if (!earliest || (cursorEnd !== undefined && earliest >= cursorEnd)) break;
      cursorEnd = earliest - 1;
    }
    return aggregateKlinesByBucket(all1s, (t) => Math.floor(t / stepMs) * stepMs, stepMs).slice(-limit);
  }
  if (norm === "1Y") {
    const raw1M = await fetchKlines(cleanSym, "1M", 240, endTime);
    return aggregateKlinesByBucket(
      raw1M,
      (t) => Date.UTC(new Date(t).getUTCFullYear(), 0, 1),
      31_536_000_000
    );
  }
  const qs = new URLSearchParams({
    symbol: cleanSym,
    interval: norm,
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
  const qs = symbol ? `?symbol=${encodeURIComponent(normalizeBinanceSymbol(symbol))}` : "";
  const raw = await fetchJson(`/api/v3/ticker/24hr${qs}`);
  const rows: any[] = Array.isArray(raw) ? raw : raw && typeof raw === "object" ? [raw] : [];
  return rows.map((r) => ({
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
  const wsInterval = SUB_MINUTE_MS[norm] ? "1s" : norm === "1Y" ? "1M" : norm;
  return `${BINANCE_WS_HOST}/ws/${normalizeBinanceSymbol(symbol).toLowerCase()}@kline_${wsInterval}`;
};

export const combinedMiniTickerWsUrl = (symbols: string[]): string => {
  const streams = symbols.map((s) => `${normalizeBinanceSymbol(s).toLowerCase()}@miniTicker`).join("/");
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
