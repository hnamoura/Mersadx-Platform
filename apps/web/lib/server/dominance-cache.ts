import {
  computeTop125Dominance,
  normalizeCoinPaprikaTickers,
  type CryptoDominanceSnapshot,
  type FearGreedSnapshot,
  type MarketCapCoinRow,
} from "@/lib/crypto-dominance";

const CACHE_TTL_MS = 90_000; // 90 seconds TTL (60-120s range)
const FNG_CACHE_TTL_MS = 300_000;

const COINGECKO_TOP125_URL =
  "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=125&page=1&sparkline=false&price_change_percentage=24h";
const COINPAPRIKA_TICKERS_URL = "https://api.coinpaprika.com/v1/tickers?limit=150";
const FEAR_GREED_URL = "https://api.alternative.me/fng/?limit=1";

const USER_AGENT = "MersadX/0.1";

let cachedSnapshot: CryptoDominanceSnapshot | null = null;
let cachedAtMs = 0;
let inFlight: Promise<CryptoDominanceSnapshot | null> | null = null;

let cachedFng: FearGreedSnapshot | undefined;
let cachedFngAtMs = 0;

function fearGreedLabelAr(value: number): string {
  if (value <= 24) return "خوف شديد";
  if (value <= 45) return "خوف";
  if (value <= 55) return "محايد";
  if (value <= 75) return "جشع";
  return "جشع شديد";
}

export async function fetchFearGreedCached(): Promise<FearGreedSnapshot | undefined> {
  const now = Date.now();
  if (cachedFng && now - cachedFngAtMs < FNG_CACHE_TTL_MS) {
    return cachedFng;
  }
  try {
    const res = await fetch(FEAR_GREED_URL, {
      headers: { Accept: "application/json", "User-Agent": USER_AGENT },
      cache: "no-store",
    });
    if (!res.ok) return cachedFng;
    const json = await res.json();
    const row = json?.data?.[0];
    const value = Number(row?.value ?? 0);
    if (!Number.isFinite(value) || value <= 0) return cachedFng;
    cachedFng = {
      value,
      classification: String(row?.value_classification || "Neutral"),
      classificationAr: fearGreedLabelAr(value),
    };
    cachedFngAtMs = now;
    return cachedFng;
  } catch {
    return cachedFng;
  }
}

async function fetchFromCoinGecko(): Promise<CryptoDominanceSnapshot | null> {
  const res = await fetch(COINGECKO_TOP125_URL, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const rows = (await res.json()) as unknown;
  if (!Array.isArray(rows) || rows.length === 0) return null;
  return computeTop125Dominance(rows as MarketCapCoinRow[], {
    source: "coingecko_top125",
    updatedAt: Date.now(),
  });
}

async function fetchFromCoinPaprika(): Promise<CryptoDominanceSnapshot | null> {
  const res = await fetch(COINPAPRIKA_TICKERS_URL, {
    headers: { Accept: "application/json", "User-Agent": USER_AGENT },
    cache: "no-store",
  });
  if (!res.ok) return null;
  const raw = (await res.json()) as unknown;
  const rows = normalizeCoinPaprikaTickers(raw);
  if (rows.length === 0) return null;
  return computeTop125Dominance(rows, {
    source: "coinpaprika_top125",
    updatedAt: Date.now(),
  });
}

async function refreshDominanceSnapshot(): Promise<CryptoDominanceSnapshot | null> {
  let fresh: CryptoDominanceSnapshot | null = null;
  const fearGreedPromise = fetchFearGreedCached();

  try {
    fresh = await fetchFromCoinGecko();
  } catch {
    fresh = null;
  }

  if (!fresh) {
    try {
      fresh = await fetchFromCoinPaprika();
    } catch {
      fresh = null;
    }
  }

  const fearGreed = await fearGreedPromise;

  if (fresh) {
    const withSentiment: CryptoDominanceSnapshot = fearGreed
      ? { ...fresh, fearGreed, stale: false }
      : { ...fresh, stale: false };
    cachedSnapshot = withSentiment;
    cachedAtMs = Date.now();
    return withSentiment;
  }

  if (cachedSnapshot) {
    return { ...cachedSnapshot, stale: true };
  }
  return null;
}

/**
 * Returns TradingView-aligned Top-125 dominance snapshot with 90s in-memory TTL cache,
 * request deduplication, and stale-while-revalidate fallback.
 */
export async function getTop125DominanceSnapshot(): Promise<CryptoDominanceSnapshot | null> {
  const now = Date.now();
  if (cachedSnapshot && now - cachedAtMs < CACHE_TTL_MS) {
    return cachedSnapshot;
  }

  if (!inFlight) {
    inFlight = refreshDominanceSnapshot().finally(() => {
      inFlight = null;
    });
  }

  // Stale-while-revalidate: serve stale immediately if we already have real data
  if (cachedSnapshot) {
    return { ...cachedSnapshot, stale: true };
  }

  return inFlight;
}

/** Test-only helper to reset the server cache between cases. */
export function _resetDominanceServerCache(): void {
  cachedSnapshot = null;
  cachedAtMs = 0;
  inFlight = null;
  cachedFng = undefined;
  cachedFngAtMs = 0;
}
