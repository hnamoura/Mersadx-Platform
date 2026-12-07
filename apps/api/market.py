"""Yahoo Finance market-data proxy with an in-memory TTL cache.

$0 multi-market expansion: no paid API key. Crypto symbols are served live by
Binance Vision in the browser; every other asset class (forex, US stocks,
metals/energy, indices, EGX) is proxied here from Yahoo Finance's public
chart endpoint and served with a short TTL cache to stay within rate limits and
Render's 512 MB memory budget.
"""

import asyncio
import time
from typing import Any, Dict, List, Optional, Tuple

import httpx
from fastapi import APIRouter, HTTPException, Query

router = APIRouter(prefix="/api/v1/market", tags=["market"])

YAHOO_HOSTS = ("https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com")
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 MersadX/0.1"
)

# ── Cache (in-memory, bounded) ──────────────────────────────────────────────
INTRADAY_TTL = 60          # 60s for intraday intervals
SLOW_TTL = 300             # 5m for daily / weekly / monthly
MAX_CACHE_ENTRIES = 256    # hard cap to protect the 512 MB budget

# key -> (expires_at_monotonic, value)
_cache: Dict[str, Tuple[float, Any]] = {}


def _cache_get(key: str) -> Any:
    entry = _cache.get(key)
    if entry is None:
        return None
    expires_at, value = entry
    if time.monotonic() >= expires_at:
        _cache.pop(key, None)
        return None
    return value


def _cache_set(key: str, value: Any, ttl: float) -> None:
    if len(_cache) >= MAX_CACHE_ENTRIES:
        # Evict the entry that will expire soonest.
        oldest_key = min(_cache, key=lambda k: _cache[k][0])
        _cache.pop(oldest_key, None)
    _cache[key] = (time.monotonic() + ttl, value)


def cache_ttl(interval: str) -> float:
    return SLOW_TTL if interval in ("1d", "3d", "1w", "1M") else INTRADAY_TTL


# ── Curated per-class symbol lists (kept in sync with packages/shared) ───────
CURATED: Dict[str, List[Tuple[str, str, str]]] = {
    "forex": [
        ("EURUSD=X", "EUR/USD", "يورو / دولار"),
        ("GBPUSD=X", "GBP/USD", "إسترليني / دولار"),
        ("USDJPY=X", "USD/JPY", "دولار / ين"),
        ("AUDUSD=X", "AUD/USD", "أسترالي / دولار"),
        ("USDCAD=X", "USD/CAD", "دولار / كندي"),
        ("USDCHF=X", "USD/CHF", "دولار / فرنك"),
        ("NZDUSD=X", "NZD/USD", "نيوزيلندي / دولار"),
        ("EURGBP=X", "EUR/GBP", "يورو / إسترليني"),
    ],
    "us": [
        ("AAPL", "Apple", "أبل"),
        ("NVDA", "NVIDIA", "إنفيديا"),
        ("TSLA", "Tesla", "تسلا"),
        ("MSFT", "Microsoft", "مايكروسوفت"),
        ("AMZN", "Amazon", "أمازون"),
        ("GOOGL", "Alphabet", "ألفابت"),
        ("META", "Meta", "ميتا"),
        ("AMD", "AMD", "إيه إم دي"),
        ("NFLX", "Netflix", "نتفليكس"),
        ("JPM", "JPMorgan", "جيه بي مورغان"),
    ],
    "metals": [
        ("GC=F", "Gold", "الذهب"),
        ("SI=F", "Silver", "الفضة"),
        ("CL=F", "Crude Oil", "النفط الخام"),
        ("NG=F", "Natural Gas", "الغاز الطبيعي"),
        ("HG=F", "Copper", "النحاس"),
        ("PL=F", "Platinum", "البلاتين"),
    ],
    "indices": [
        ("^GSPC", "S&P 500", "إس آند بي 500"),
        ("^IXIC", "Nasdaq", "ناسداك"),
        ("^DJI", "Dow Jones", "داو جونز"),
        ("^RUT", "Russell 2000", "راسل 2000"),
        ("^VIX", "VIX", "مؤشر التقلب"),
    ],
    "egx": [
        ("COMI.CA", "Commercial International Bank", "البنك التجاري الدولي"),
        ("TMGH.CA", "Talaat Moustafa Group", "طلعت مصطفى"),
        ("EAST.CA", "Eastern Company", "الشرقية"),
        ("HRHO.CA", "EFG Hermes", "إي إف جي هيرميس"),
        ("SWDY.CA", "Suez Cement", "سويس للأسمنت"),
        ("ABUK.CA", "Abu Qir Fertilizer", "أبو قير للأسمدة"),
        ("MFPC.CA", "Misr Fertilizers (MOPCO)", "مصر للأسمدة"),
        ("ORWE.CA", "Oriental Weavers", "النساجون الشرقيون"),
        ("ESRS.CA", "Elsewedy Electric", "السويدي إليكتريك"),
        ("SKPC.CA", "Sidi Kerir Petrochemicals", "سيدي كرير للبتروكيماويات"),
    ],
}

VALID_ASSET_CLASSES = set(CURATED.keys())

# ── Interval planning ───────────────────────────────────────────────────────
# target interval -> (yahoo interval, yahoo range, base interval seconds)
YAHOO_PLAN: Dict[str, Tuple[str, str, int]] = {
    "1m": ("1m", "1d", 60),
    "3m": ("1m", "1d", 60),
    "5m": ("5m", "1d", 300),
    "15m": ("15m", "5d", 900),
    "30m": ("30m", "5d", 1800),
    "1h": ("60m", "1mo", 3600),
    "2h": ("60m", "1mo", 3600),
    "4h": ("60m", "3mo", 3600),
    "6h": ("60m", "3mo", 3600),
    "8h": ("60m", "3mo", 3600),
    "12h": ("60m", "6mo", 3600),
    "1d": ("1d", "1y", 86400),
    "3d": ("1d", "2y", 86400),
    "1w": ("1wk", "5y", 604800),
    "1M": ("1mo", "10y", 2592000),
}

TARGET_SECONDS: Dict[str, int] = {
    "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800,
    "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "8h": 28800,
    "12h": 43200, "1d": 86400, "3d": 259200, "1w": 604800, "1M": 2592000,
}

DEFAULT_PLAN = ("60m", "1mo", 3600)


async def _yahoo_get(client: httpx.AsyncClient, path: str, params: Dict[str, Any]) -> Any:
    last_status = None
    for host in YAHOO_HOSTS:
        try:
            resp = await client.get(f"{host}{path}", params=params)
        except httpx.HTTPError:
            last_status = 502
            continue
        if resp.status_code == 200:
            return resp.json()
        last_status = resp.status_code
    raise HTTPException(status_code=502, detail=f"Yahoo Finance error ({last_status})")


def _resample(candles: List[Dict[str, Any]], target_seconds: int) -> List[Dict[str, Any]]:
    """Aggregate base candles (seconds) into target_seconds buckets."""
    buckets: Dict[int, Dict[str, Any]] = {}
    for c in candles:
        ts = int(c["timestamp"])
        bucket = (ts // target_seconds) * target_seconds
        existing = buckets.get(bucket)
        if existing is None:
            buckets[bucket] = {
                "timestamp": bucket * 1000,
                "open": c["open"],
                "high": c["high"],
                "low": c["low"],
                "close": c["close"],
                "volume": c["volume"],
            }
        else:
            existing["high"] = max(existing["high"], c["high"])
            existing["low"] = min(existing["low"], c["low"])
            existing["close"] = c["close"]
            existing["volume"] += c["volume"]
    return [buckets[k] for k in sorted(buckets.keys())]


async def fetch_ohlcv(symbol: str, interval: str) -> Dict[str, Any]:
    y_interval, y_range, base_seconds = YAHOO_PLAN.get(interval, DEFAULT_PLAN)
    target_seconds = TARGET_SECONDS.get(interval, 3600)

    cache_key = f"ohlcv:{symbol}:{interval}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    params = {
        "interval": y_interval,
        "range": y_range,
        "includePrePost": "false",
        "events": "div,splits",
    }
    async with httpx.AsyncClient(timeout=15.0, headers={"User-Agent": USER_AGENT}) as client:
        data = await _yahoo_get(client, f"/v8/finance/chart/{symbol}", params)

    try:
        result = data["chart"]["result"][0]
    except (KeyError, IndexError, TypeError):
        raise HTTPException(status_code=404, detail=f"No data for symbol {symbol}")

    timestamps = result.get("timestamp") or []
    quote = (result.get("indicators") or {}).get("quote", [{}])[0]
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    closes = quote.get("close") or []
    volumes = quote.get("volume") or []

    base: List[Dict[str, Any]] = []
    for i, ts in enumerate(timestamps):
        o, h, l, c = opens[i], highs[i], lows[i], closes[i]
        if None in (o, h, l, c):
            continue
        v = volumes[i] if i < len(volumes) and volumes[i] is not None else 0.0
        base.append(
            {
                "timestamp": ts,
                "open": float(o),
                "high": float(h),
                "low": float(l),
                "close": float(c),
                "volume": float(v),
            }
        )

    if not base:
        raise HTTPException(status_code=404, detail=f"No candles for symbol {symbol}")

    candles = base if base_seconds >= target_seconds else _resample(base, target_seconds)

    payload = {
        "symbol": symbol,
        "interval": interval,
        "asset_class": None,
        "delayed": True,
        "candles": candles,
    }
    _cache_set(cache_key, payload, cache_ttl(interval))
    return payload


async def _fetch_quote(client: httpx.AsyncClient, symbol: str, name_en: str, name_ar: str) -> Optional[Dict[str, Any]]:
    try:
        data = await _yahoo_get(
            client,
            f"/v8/finance/chart/{symbol}",
            {"interval": "1d", "range": "1d", "includePrePost": "false"},
        )
        meta = data["chart"]["result"][0]["meta"]
    except (HTTPException, KeyError, IndexError, TypeError):
        return None

    price = meta.get("regularMarketPrice")
    prev = meta.get("chartPreviousClose") or meta.get("previousClose") or price
    if price is None:
        return None
    change = float(price) - float(prev) if prev else 0.0
    change_percent = (change / float(prev) * 100.0) if prev else 0.0
    return {
        "symbol": symbol,
        "nameEn": name_en,
        "nameAr": name_ar,
        "price": float(price),
        "change": change,
        "changePercent": change_percent,
        "high": float(meta.get("regularMarketDayHigh") or price),
        "low": float(meta.get("regularMarketDayLow") or price),
        "volume": float(meta.get("regularMarketVolume") or 0.0),
        "delayed": True,
    }


async def fetch_quotes(asset_class: str) -> Dict[str, Any]:
    cache_key = f"quotes:{asset_class}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    symbols = CURATED.get(asset_class, [])
    async with httpx.AsyncClient(timeout=15.0, headers={"User-Agent": USER_AGENT}) as client:
        results = await asyncio.gather(
            *[_fetch_quote(client, s, n_en, n_ar) for (s, n_en, n_ar) in symbols]
        )

    quotes = [q for q in results if q is not None]
    payload = {
        "asset_class": asset_class,
        "delayed": True,
        "quotes": quotes,
    }
    _cache_set(cache_key, payload, INTRADAY_TTL)
    return payload


# ── Routes ──────────────────────────────────────────────────────────────────
@router.get("/ohlcv")
async def market_ohlcv(
    symbol: str = Query(..., description="Yahoo Finance symbol, e.g. AAPL or EURUSD=X"),
    interval: str = Query("1h", description="1m|3m|5m|15m|30m|1h|2h|4h|6h|8h|12h|1d|3d|1w|1M"),
    asset_class: str = Query(..., description="forex|us|metals|indices|egx"),
):
    if asset_class not in VALID_ASSET_CLASSES:
        raise HTTPException(
            status_code=400,
            detail="asset_class must be one of forex|us|metals|indices|egx",
        )
    if interval not in TARGET_SECONDS:
        raise HTTPException(status_code=400, detail="Unsupported interval")
    payload = await fetch_ohlcv(symbol.strip(), interval)
    payload["asset_class"] = asset_class
    return payload


@router.get("/quotes")
async def market_quotes(
    asset_class: str = Query(..., description="forex|us|metals|indices|egx"),
):
    if asset_class not in VALID_ASSET_CLASSES:
        raise HTTPException(
            status_code=400,
            detail="asset_class must be one of forex|us|metals|indices|egx",
        )
    return await fetch_quotes(asset_class)


async def _fetch_json_url(client: httpx.AsyncClient, url: str) -> Any:
    resp = await client.get(url)
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Upstream HTTP {resp.status_code}")
    return resp.json()


async def fetch_global_crypto() -> Dict[str, Any]:
    cache_key = "global_crypto"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
        data = await _fetch_json_url(client, "https://api.coingecko.com/api/v3/global")
    raw = data.get("data") or {}
    pct_map = raw.get("market_cap_percentage") or {}
    cap_map = raw.get("total_market_cap") or {}
    payload = {
        "btcDominance": round(float(pct_map.get("btc") or 0.0), 2),
        "ethDominance": round(float(pct_map.get("eth") or 0.0), 2),
        "totalMarketCapUsd": float(cap_map.get("usd") or 0.0),
        "marketCapChange24h": round(float(raw.get("market_cap_change_percentage_24h_usd") or 0.0), 2),
        "activeCryptos": int(raw.get("active_cryptocurrencies") or 0),
    }
    _cache_set(cache_key, payload, SLOW_TTL)
    return payload


async def fetch_market_news(query: str = "crypto OR bitcoin OR forex OR gold") -> Dict[str, Any]:
    clean_q = (query or "crypto OR forex OR gold").strip()[:80]
    cache_key = f"news:{clean_q.lower()}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    import urllib.parse
    encoded_q = urllib.parse.quote(clean_q)
    url = f"https://api.gdeltproject.org/api/v2/doc/doc?query={encoded_q}&mode=ArtList&maxrecords=12&format=json&sort=datedesc"
    async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
        data = await _fetch_json_url(client, url)
    articles = []
    for item in (data.get("articles") or [])[:12]:
        title = item.get("title")
        link = item.get("url")
        if not title or not link:
            continue
        articles.append(
            {
                "title": str(title),
                "url": str(link),
                "source": str(item.get("domain") or item.get("sourcecountry") or "Market Wire"),
                "seendate": str(item.get("seendate") or ""),
            }
        )
    payload = {"query": clean_q, "articles": articles}
    _cache_set(cache_key, payload, SLOW_TTL)
    return payload


@router.get("/global")
async def market_global():
    return await fetch_global_crypto()


@router.get("/news")
async def market_news(
    q: str = Query("crypto OR bitcoin OR forex OR gold", description="Headline search query"),
):
    return await fetch_market_news(q)