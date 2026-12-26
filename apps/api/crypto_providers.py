"""Keyless ($0, zero-API-key) multi-exchange & CoinGecko/GeckoTerminal crypto market data.

Provides bounded-TTL in-memory instrument catalogs, unified crypto search,
spot quotes, and OHLCV waterfall resolution across:
- Binance Vision Spot (all supported quotes: USDT/USDC/FDUSD/BTC/ETH/BNB/EUR/TRY)
- Binance Futures (fapi)
- MEXC Spot v3 & MEXC Futures v1
- Bybit v5 (spot / linear)
- OKX v5 (spot / swap)
- Gate.io v4 (spot)
- CoinGecko Public, CoinPaprika Public, and GeckoTerminal v2 (DEX fallback)
"""

from __future__ import annotations

import asyncio
import re
import time
from contextlib import asynccontextmanager
from typing import Any, Callable, Dict, List, Optional, Tuple

_COINGECKO_ID_RE = re.compile(r"^[a-z0-9-]{1,64}$")
_MEXC_CONTRACT_RE = re.compile(r"^[A-Z0-9_]{2,32}$")
MEXC_BULK_TTL_SEC = 12.0
_mexc_spot_bulk_cache: Tuple[float, Dict[str, Dict[str, Any]]] = (0.0, {})
_mexc_fut_bulk_cache: Tuple[float, Dict[str, Dict[str, Any]]] = (0.0, {})
_mexc_spot_locks: Dict[int, asyncio.Lock] = {}
_mexc_fut_locks: Dict[int, asyncio.Lock] = {}

# ── Dedicated Chart Fast-Lane Pool, Short-TTL Cache & Failover State ─────────
# Completely isolated from DerivativesCollector bulk screener HTTP pools.
_CHART_FAST_LANE_TTL_FAST = 10.0     # <= 5m (incl. sub-minute)
_CHART_FAST_LANE_TTL_MED = 25.0      # 15m - 1h (and 2h)
_CHART_FAST_LANE_TTL_SLOW = 60.0     # >= 4h
_CHART_STALE_MAX_SEC = 600.0         # serve stale candles up to 10m on transient upstream failure
_CHART_STALE_MAX_ENTRIES = 256
_CHART_429_COOLDOWN_SEC = 20.0
_CHART_TIMEOUT_COOLDOWN_SEC = 8.0
_CHART_GEO_COOLDOWN_SEC = 900.0

_chart_stale_kline_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_chart_provider_cooldown: Dict[str, float] = {}
_chart_http_client: Optional[Any] = None
_REAL_CHART_HTTPX_CLS: Optional[Any] = None


def chart_kline_cache_ttl(interval: str) -> float:
    """Short-TTL cache policy for interactive chart candles."""
    iv = (interval or "1h").strip()
    if iv in ("1s", "5s", "10s", "15s", "30s", "1m", "3m", "5m"):
        return _CHART_FAST_LANE_TTL_FAST
    if iv in ("15m", "30m", "1h", "2h"):
        return _CHART_FAST_LANE_TTL_MED
    return _CHART_FAST_LANE_TTL_SLOW


def _chart_provider_in_cooldown(provider: str) -> bool:
    return time.monotonic() < _chart_provider_cooldown.get(provider, 0.0)


def _mark_chart_provider_cooldown(provider: str, duration_sec: float) -> None:
    if duration_sec <= 0.0:
        return
    until = time.monotonic() + duration_sec
    if until > _chart_provider_cooldown.get(provider, 0.0):
        _chart_provider_cooldown[provider] = until


def _chart_stale_get(key: str) -> Optional[Dict[str, Any]]:
    entry = _chart_stale_kline_cache.get(key)
    if entry is None:
        return None
    expires_at, val = entry
    if time.monotonic() >= expires_at:
        _chart_stale_kline_cache.pop(key, None)
        return None
    return val


def _chart_stale_set(key: str, val: Dict[str, Any]) -> None:
    if key not in _chart_stale_kline_cache and len(_chart_stale_kline_cache) >= _CHART_STALE_MAX_ENTRIES:
        oldest = min(_chart_stale_kline_cache, key=lambda k: _chart_stale_kline_cache[k][0])
        _chart_stale_kline_cache.pop(oldest, None)
    _chart_stale_kline_cache[key] = (time.monotonic() + _CHART_STALE_MAX_SEC, val)


def clear_chart_caches() -> None:
    """Clear chart fast-lane stale cache and per-provider cooldowns (used by tests)."""
    _chart_stale_kline_cache.clear()
    _chart_provider_cooldown.clear()


@asynccontextmanager
async def _get_chart_fast_lane_client():
    """Return dedicated pooled httpx.AsyncClient for interactive chart kline routes."""
    global _chart_http_client, _REAL_CHART_HTTPX_CLS
    if _REAL_CHART_HTTPX_CLS is None:
        _REAL_CHART_HTTPX_CLS = httpx.AsyncClient
    timeout = httpx.Timeout(connect=4.0, read=5.0, write=4.0, pool=3.0)
    if httpx.AsyncClient is not _REAL_CHART_HTTPX_CLS:
        async with httpx.AsyncClient(timeout=timeout, headers={"User-Agent": USER_AGENT}) as mock_cli:
            yield mock_cli
        return
    if _chart_http_client is None or _chart_http_client.is_closed:
        _chart_http_client = httpx.AsyncClient(
            timeout=timeout,
            headers={"User-Agent": USER_AGENT},
            limits=httpx.Limits(max_connections=16, max_keepalive_connections=8),
        )
    yield _chart_http_client


async def close_chart_http_client() -> None:
    global _chart_http_client
    if _chart_http_client is not None and not _chart_http_client.is_closed:
        await _chart_http_client.aclose()
    _chart_http_client = None


def _get_mexc_lock(store: Dict[int, asyncio.Lock]) -> asyncio.Lock:
    loop = asyncio.get_running_loop()
    lid = id(loop)
    lock = store.get(lid)
    if lock is None:
        if len(store) > 8:
            store.clear()
        lock = asyncio.Lock()
        store[lid] = lock
    return lock


def clear_mexc_bulk_caches() -> None:
    global _mexc_spot_bulk_cache, _mexc_fut_bulk_cache
    _mexc_spot_bulk_cache = (0.0, {})
    _mexc_fut_bulk_cache = (0.0, {})
    _mexc_spot_locks.clear()
    _mexc_fut_locks.clear()


async def fetch_mexc_spot_bulk_tickers(
    client: Optional[httpx.AsyncClient] = None,
) -> Dict[str, Dict[str, Any]]:
    """Single-flight 12s cached bulk fetcher for MEXC Spot 24hr tickers."""
    global _mexc_spot_bulk_cache
    now = time.monotonic()
    if _mexc_spot_bulk_cache[1] and now < _mexc_spot_bulk_cache[0]:
        return _mexc_spot_bulk_cache[1]

    lock = _get_mexc_lock(_mexc_spot_locks)
    async with lock:
        now = time.monotonic()
        if _mexc_spot_bulk_cache[1] and now < _mexc_spot_bulk_cache[0]:
            return _mexc_spot_bulk_cache[1]

        async def _do_fetch(cli: httpx.AsyncClient) -> Dict[str, Dict[str, Any]]:
            r = await cli.get("https://api.mexc.com/api/v3/ticker/24hr")
            if r.status_code != 200:
                return {}
            rows = r.json()
            if not isinstance(rows, list):
                return {}
            out: Dict[str, Dict[str, Any]] = {}
            for row in rows:
                if not isinstance(row, dict):
                    continue
                sym = str(row.get("symbol") or "").upper()
                if not sym:
                    continue
                price = _safe_float(row.get("lastPrice"))
                if price <= 0:
                    continue
                out[sym] = row
            return out

        try:
            if client is not None:
                data = await _do_fetch(client)
            else:
                async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as own_client:
                    data = await _do_fetch(own_client)
            if data:
                _mexc_spot_bulk_cache = (time.monotonic() + MEXC_BULK_TTL_SEC, data)
                return data
        except Exception:
            pass
        return _mexc_spot_bulk_cache[1]


async def fetch_mexc_futures_bulk_tickers(
    client: Optional[httpx.AsyncClient] = None,
) -> Dict[str, Dict[str, Any]]:
    """Single-flight 12s cached bulk fetcher for MEXC Futures contract tickers."""
    global _mexc_fut_bulk_cache
    now = time.monotonic()
    if _mexc_fut_bulk_cache[1] and now < _mexc_fut_bulk_cache[0]:
        return _mexc_fut_bulk_cache[1]

    lock = _get_mexc_lock(_mexc_fut_locks)
    async with lock:
        now = time.monotonic()
        if _mexc_fut_bulk_cache[1] and now < _mexc_fut_bulk_cache[0]:
            return _mexc_fut_bulk_cache[1]

        async def _do_fetch(cli: httpx.AsyncClient) -> Dict[str, Dict[str, Any]]:
            r = await cli.get("https://contract.mexc.com/api/v1/contract/ticker")
            if r.status_code != 200:
                return {}
            rows = (r.json() or {}).get("data") or []
            if not isinstance(rows, list):
                return {}
            out: Dict[str, Dict[str, Any]] = {}
            for row in rows:
                if not isinstance(row, dict):
                    continue
                sym = str(row.get("symbol") or "").upper()
                if not sym:
                    continue
                price = _safe_float(row.get("lastPrice"))
                if price <= 0:
                    continue
                out[sym] = row
            return out

        try:
            if client is not None:
                data = await _do_fetch(client)
            else:
                async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as own_client:
                    data = await _do_fetch(own_client)
            if data:
                _mexc_fut_bulk_cache = (time.monotonic() + MEXC_BULK_TTL_SEC, data)
                return data
        except Exception:
            pass
        return _mexc_fut_bulk_cache[1]


def _format_mexc_spot_quote(clean: str, base: str, quote: str, row: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    price = _safe_float(row.get("lastPrice"))
    if price <= 0:
        return None
    raw_pct = _safe_float(row.get("priceChangePercent"))
    # MEXC v3 /ticker/24hr returns fractional ratio (e.g. "0.025") on some endpoints
    # or percent on others; keep existing convention matching single-symbol endpoint.
    return {
        "symbol": clean,
        "nameEn": f"{base}/{quote} (MEXC)",
        "nameAr": f"{base}/{quote} (MEXC)",
        "price": price,
        "change": _safe_float(row.get("priceChange")),
        "changePercent": raw_pct,
        "high": _safe_float(row.get("highPrice"), price),
        "low": _safe_float(row.get("lowPrice"), price),
        "volume": _safe_float(row.get("volume")),
        "quoteVolume": _safe_float(row.get("quoteVolume")),
        "delayed": False,
        "source": "mexc_spot",
    }


def _format_mexc_fut_quote(clean: str, base: str, quote: str, row: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    price = _safe_float(row.get("lastPrice"))
    if price <= 0:
        return None
    chg_pct = _safe_float(row.get("riseFallRate")) * 100.0
    return {
        "symbol": clean,
        "nameEn": f"{base}/{quote} (MEXC Perp)",
        "nameAr": f"{base}/{quote} (MEXC عقود)",
        "price": price,
        "change": price * (chg_pct / 100.0),
        "changePercent": chg_pct,
        "high": _safe_float(row.get("high24Price"), price),
        "low": _safe_float(row.get("lower24Price"), price),
        "volume": _safe_float(row.get("volume24")),
        "quoteVolume": _safe_float(row.get("amount24") or row.get("volume24")),
        "delayed": False,
        "source": "mexc_futures",
    }


async def lookup_mexc_bulk_quote(
    symbol: str,
    prefer_futures: bool = False,
    client: Optional[httpx.AsyncClient] = None,
) -> Optional[Dict[str, Any]]:
    """Lookup any MEXC symbol from the shared 12s bulk cache (spot primary, futures fallback)."""
    clean = symbol.split("#", 1)[0].strip()
    _, body = strip_tag_and_prefix(clean)
    base, quote = _pair_variants(body)
    pair = f"{base}{quote}".upper()
    contract = f"{base}_{quote}".upper()

    if not prefer_futures:
        spot_map = await fetch_mexc_spot_bulk_tickers(client=client)
        row = spot_map.get(pair)
        if row:
            return _format_mexc_spot_quote(clean, base, quote, row)

    fut_map = await fetch_mexc_futures_bulk_tickers(client=client)
    frow = fut_map.get(contract) or fut_map.get(pair)
    if frow:
        return _format_mexc_fut_quote(clean, base, quote, frow)
    return None
_GT_NETWORK_RE = re.compile(r"^[a-z0-9_-]{1,32}$")
_GT_ADDR_RE = re.compile(r"^[A-Za-z0-9_-]{8,128}$")
_PAIR_CHARS_RE = re.compile(r"^[A-Za-z0-9]{1,24}$")
SUB_MINUTE_INTERVALS = ("5s", "10s", "15s", "30s")

import httpx
from logo_manifest import get_cached_logo_url, is_safe_https_image_url

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 MersadX/0.2"
)

CATALOG_TTL = 300.0
_BINANCE_VISION_BLOCKED_UNTIL = 0.0
_BINANCE_COOLDOWN_SEC = 180.0


def _binance_vision_in_cooldown(cache_get: Optional[Callable[[str], Any]] = None) -> bool:
    if cache_get and cache_get("neg:binance_vision_blocked"):
        return True
    return time.monotonic() < _BINANCE_VISION_BLOCKED_UNTIL


def _mark_binance_vision_cooldown(
    status_code: int, cache_set: Optional[Callable[[str, Any, float], None]] = None
) -> None:
    global _BINANCE_VISION_BLOCKED_UNTIL
    if status_code in (429, 451):
        _BINANCE_VISION_BLOCKED_UNTIL = time.monotonic() + _BINANCE_COOLDOWN_SEC
        if cache_set:
            cache_set("neg:binance_vision_blocked", True, _BINANCE_COOLDOWN_SEC)


def _json_or_none(resp: httpx.Response) -> Any:
    if resp.status_code != 200:
        return None
    try:
        return resp.json()
    except Exception:
        return None
QUOTE_COOLDOWN_SUFFIXES = (
    "USDT",
    "USDC",
    "FDUSD",
    "BUSD",
    "TUSD",
    "USDE",
    "PYUSD",
    "USD",
    "BTC",
    "ETH",
    "BNB",
    "EUR",
    "TRY",
)

EXCHANGE_PREFIXES = {
    "BINANCE": "BINANCE",
    "BINANCEF": "BINANCEF",
    "MEXC": "MEXC",
    "MEXCF": "MEXCF",
    "BYBIT": "BYBIT",
    "OKX": "OKX",
    "GATE": "GATE",
    "GATEIO": "GATE",
    "KUCOIN": "KUCOIN",
    "BITGET": "BITGET",
    "CG": "CG",
    "COINGECKO": "CG",
    "GT": "GT",
    "GECKOTERMINAL": "GT",
}

TARGET_SECONDS: Dict[str, int] = {
    "1s": 1, "5s": 5, "10s": 10, "15s": 15, "30s": 30,
    "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800,
    "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "8h": 28800,
    "12h": 43200, "1d": 86400, "3d": 259200, "1w": 604800, "1M": 2592000, "1Y": 31536000,
}


_PERP_SUFFIX_RE = re.compile(r"(?:\.P|[-_](?:SWAP|PERP|FUT|FUTURE))$", re.IGNORECASE)


def _strip_perp_suffix(raw: str) -> str:
    return _PERP_SUFFIX_RE.sub("", (raw or "").strip())


def strip_tag_and_prefix(raw_symbol: str) -> Tuple[Optional[str], str]:
    clean = (raw_symbol or "").split("#", 1)[0].strip()
    if ":" in clean:
        prefix, rest = clean.split(":", 1)
        mapped = EXCHANGE_PREFIXES.get(prefix.strip().upper())
        if mapped:
            if mapped in ("CG", "GT"):
                return mapped, rest.strip()
            return mapped, _strip_perp_suffix(rest.strip().upper())
    return None, _strip_perp_suffix(clean.upper())


def split_base_quote(raw_sym: str) -> Tuple[str, str]:
    clean = (raw_sym or "").strip()
    if clean.upper().startswith(("GT:", "CG:")):
        return clean, ""
    upper = _strip_perp_suffix(clean.upper())
    if "/" in upper and len(upper) > 24:
        # e.g. GeckoTerminal pool path `solana/address...`
        return clean, ""
    for sep in ("-", "_", "/"):
        if sep in upper:
            parts = [p for p in upper.split(sep) if p]
            if len(parts) >= 3 and parts[-1] in ("SWAP", "PERP", "FUT", "FUTURE", "USDT", "USDC"):
                return parts[0], parts[1]
            if len(parts) == 2:
                if parts[1] in ("SWAP", "PERP", "FUT", "FUTURE"):
                    return parts[0], ""
                return parts[0], parts[1]
    for q in QUOTE_COOLDOWN_SUFFIXES:
        if len(upper) > len(q) and upper.endswith(q):
            return upper[: -len(q)], q
    return upper, ""


def resample_candles(candles: List[Dict[str, Any]], target_seconds: int) -> List[Dict[str, Any]]:
    if not candles or target_seconds <= 0:
        return candles
    buckets: Dict[int, Dict[str, Any]] = {}
    for c in candles:
        raw_ts = int(c["timestamp"])
        ts_sec = raw_ts // 1000 if raw_ts >= 10**12 else raw_ts
        bucket = (ts_sec // target_seconds) * target_seconds
        ex = buckets.get(bucket)
        if ex is None:
            buckets[bucket] = {
                "timestamp": bucket * 1000,
                "open": float(c["open"]),
                "high": float(c["high"]),
                "low": float(c["low"]),
                "close": float(c["close"]),
                "volume": float(c.get("volume") or 0.0),
            }
        else:
            ex["high"] = max(ex["high"], float(c["high"]))
            ex["low"] = min(ex["low"], float(c["low"]))
            ex["close"] = float(c["close"])
            ex["volume"] += float(c.get("volume") or 0.0)
    return [buckets[k] for k in sorted(buckets.keys())]


def _safe_opt_float(val: Any) -> Optional[float]:
    if val is None or val == "":
        return None
    try:
        out = float(val)
        return out if out == out else None
    except (TypeError, ValueError):
        return None
def _safe_float(val: Any, default: float = 0.0) -> float:
    out = _safe_opt_float(val)
    return out if out is not None else default


def _normalize_binance_bar(row: List[Any]) -> Dict[str, Any]:
    return {
        "timestamp": int(row[0]),
        "open": float(row[1]),
        "high": float(row[2]),
        "low": float(row[3]),
        "close": float(row[4]),
        "volume": float(row[5]),
    }


def _should_resample(base_tf_sec: int, target_tf: str) -> Optional[int]:
    t_sec = TARGET_SECONDS.get(target_tf, 3600)
    if base_tf_sec > 0 and t_sec > base_tf_sec:
        return t_sec
    return None


# ── Exchange Catalog Loaders (1 cached lightweight call per exchange) ─────────

async def _fetch_binance_spot_catalog(
    client: httpx.AsyncClient,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
) -> List[Dict[str, Any]]:
    cached = cache_get("cat:binance_spot")
    if cached is not None:
        return cached
    if _binance_vision_in_cooldown(cache_get):
        return []
    out: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://data-api.binance.vision/api/v3/ticker/24hr")
        _mark_binance_vision_cooldown(r.status_code, cache_set)
        rows = _json_or_none(r)
        if isinstance(rows, list):
            for row in rows:
                sym = str(row.get("symbol") or "").upper()
                base, quote = split_base_quote(sym)
                if not sym or not quote:
                    continue
                price = _safe_float(row.get("lastPrice"))
                if price <= 0:
                    continue
                out.append({
                    "symbol": sym,
                    "displaySymbol": f"{base}/{quote}",
                    "base": base,
                    "quote": quote,
                    "exchange": "BINANCE",
                    "source": "binance_spot",
                    "price": price,
                    "changePercent": _safe_float(row.get("priceChangePercent")),
                    "quoteVolume": _safe_float(row.get("quoteVolume")),
                })
    except Exception:
        out = []
    if out:
        out.sort(key=lambda x: x["quoteVolume"], reverse=True)
        cache_set("cat:binance_spot", out, CATALOG_TTL)
    return out


async def _fetch_mexc_spot_catalog(
    client: httpx.AsyncClient,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
) -> List[Dict[str, Any]]:
    cached = cache_get("cat:mexc_spot")
    if cached is not None:
        return cached
    out: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://api.mexc.com/api/v3/ticker/24hr")
        rows = _json_or_none(r)
        if isinstance(rows, list):
            for row in rows:
                sym = str(row.get("symbol") or "").upper()
                base, quote = split_base_quote(sym)
                if not sym or not quote:
                    continue
                price = _safe_float(row.get("lastPrice"))
                if price <= 0:
                    continue
                out.append({
                    "symbol": f"MEXC:{sym}",
                    "rawSymbol": sym,
                    "displaySymbol": f"{base}/{quote}",
                    "base": base,
                    "quote": quote,
                    "exchange": "MEXC",
                    "source": "mexc_spot",
                    "price": price,
                    "changePercent": _safe_float(row.get("priceChangePercent")),
                    "quoteVolume": _safe_float(row.get("quoteVolume")),
                })
    except Exception:
        out = []
    if out:
        out.sort(key=lambda x: x["quoteVolume"], reverse=True)
        cache_set("cat:mexc_spot", out, CATALOG_TTL)
    return out


async def _fetch_mexc_futures_catalog(
    client: httpx.AsyncClient,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
) -> List[Dict[str, Any]]:
    cached = cache_get("cat:mexc_fut")
    if cached is not None:
        return cached
    out: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://contract.mexc.com/api/v1/contract/ticker")
        data = (r.json() or {}).get("data") if r.status_code == 200 else None
        if isinstance(data, list):
            for row in data:
                sym = str(row.get("symbol") or "").upper()
                base, quote = split_base_quote(sym)
                price = _safe_float(row.get("lastPrice"))
                if not sym or price <= 0:
                    continue
                out.append({
                    "symbol": f"MEXCF:{sym}",
                    "rawSymbol": sym,
                    "displaySymbol": f"{base}/{quote} Perp",
                    "base": base,
                    "quote": quote,
                    "exchange": "MEXCF",
                    "source": "mexc_futures",
                    "price": price,
                    "changePercent": _safe_float(row.get("riseFallRate")) * 100.0,
                    "quoteVolume": _safe_float(row.get("amount24") or row.get("volume24")),
                })
    except Exception:
        out = []
    if out:
        out.sort(key=lambda x: x["quoteVolume"], reverse=True)
        cache_set("cat:mexc_fut", out, CATALOG_TTL)
    return out


async def _fetch_bybit_spot_catalog(
    client: httpx.AsyncClient,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
) -> List[Dict[str, Any]]:
    cached = cache_get("cat:bybit_spot")
    if cached is not None:
        return cached
    out: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://api.bybit.com/v5/market/tickers", params={"category": "spot"})
        rows = (((r.json() or {}).get("result") or {}).get("list")) if r.status_code == 200 else None
        if isinstance(rows, list):
            for row in rows:
                sym = str(row.get("symbol") or "").upper()
                base, quote = split_base_quote(sym)
                price = _safe_float(row.get("lastPrice"))
                if not sym or not quote or price <= 0:
                    continue
                out.append({
                    "symbol": f"BYBIT:{sym}",
                    "rawSymbol": sym,
                    "displaySymbol": f"{base}/{quote}",
                    "base": base,
                    "quote": quote,
                    "exchange": "BYBIT",
                    "source": "bybit_spot",
                    "price": price,
                    "changePercent": _safe_float(row.get("price24hPcnt")) * 100.0,
                    "quoteVolume": _safe_float(row.get("turnover24h")),
                })
    except Exception:
        out = []
    if out:
        out.sort(key=lambda x: x["quoteVolume"], reverse=True)
        cache_set("cat:bybit_spot", out, CATALOG_TTL)
    return out


async def _fetch_okx_spot_catalog(
    client: httpx.AsyncClient,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
) -> List[Dict[str, Any]]:
    cached = cache_get("cat:okx_spot")
    if cached is not None:
        return cached
    out: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://www.okx.com/api/v5/market/tickers", params={"instType": "SPOT"})
        rows = (r.json() or {}).get("data") if r.status_code == 200 else None
        if isinstance(rows, list):
            for row in rows:
                inst = str(row.get("instId") or "").upper()
                base, quote = split_base_quote(inst)
                price = _safe_float(row.get("last"))
                if not inst or not quote or price <= 0:
                    continue
                open24 = _safe_float(row.get("open24h"), price)
                chg_pct = ((price - open24) / open24 * 100.0) if open24 > 0 else 0.0
                out.append({
                    "symbol": f"OKX:{inst}",
                    "rawSymbol": inst,
                    "displaySymbol": f"{base}/{quote}",
                    "base": base,
                    "quote": quote,
                    "exchange": "OKX",
                    "source": "okx_spot",
                    "price": price,
                    "changePercent": round(chg_pct, 2),
                    "quoteVolume": _safe_float(row.get("volCcy24h")),
                })
    except Exception:
        out = []
    if out:
        out.sort(key=lambda x: x["quoteVolume"], reverse=True)
        cache_set("cat:okx_spot", out, CATALOG_TTL)
    return out


async def _fetch_gate_spot_catalog(
    client: httpx.AsyncClient,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
) -> List[Dict[str, Any]]:
    cached = cache_get("cat:gate_spot")
    if cached is not None:
        return cached
    out: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://api.gateio.ws/api/v4/spot/tickers")
        rows = _json_or_none(r)
        if isinstance(rows, list):
            for row in rows:
                pair = str(row.get("currency_pair") or "").upper()
                base, quote = split_base_quote(pair)
                price = _safe_float(row.get("last"))
                if not pair or not quote or price <= 0:
                    continue
                out.append({
                    "symbol": f"GATE:{pair}",
                    "rawSymbol": pair,
                    "displaySymbol": f"{base}/{quote}",
                    "base": base,
                    "quote": quote,
                    "exchange": "GATE",
                    "source": "gate_spot",
                    "price": price,
                    "changePercent": _safe_float(row.get("change_percentage")),
                    "quoteVolume": _safe_float(row.get("quote_volume")),
                })
    except Exception:
        out = []
    if out:
        out.sort(key=lambda x: x["quoteVolume"], reverse=True)
        cache_set("cat:gate_spot", out, CATALOG_TTL)
    return out


async def _fetch_binance_futures_catalog(
    client: httpx.AsyncClient,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
) -> List[Dict[str, Any]]:
    cached = cache_get("cat:binance_fut")
    if cached is not None:
        return cached
    out: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://fapi.binance.com/fapi/v1/ticker/24hr")
        rows = _json_or_none(r)
        if isinstance(rows, list):
            for row in rows:
                sym = str(row.get("symbol") or "").upper()
                base, quote = split_base_quote(sym)
                price = _safe_float(row.get("lastPrice"))
                if not sym or not quote or price <= 0:
                    continue
                out.append({
                    "symbol": f"BINANCEF:{sym}",
                    "rawSymbol": sym,
                    "displaySymbol": f"{base}/{quote} Perp",
                    "base": base,
                    "quote": quote,
                    "exchange": "BINANCEF",
                    "source": "binance_futures",
                    "price": price,
                    "changePercent": _safe_float(row.get("priceChangePercent")),
                    "quoteVolume": _safe_float(row.get("quoteVolume")),
                })
    except Exception:
        out = []
    if out:
        out.sort(key=lambda x: x["quoteVolume"], reverse=True)
        cache_set("cat:binance_fut", out, CATALOG_TTL)
    return out


# ── Unified Keyless Crypto Search ─────────────────────────────────────────────

def _score_search_item(item: Dict[str, Any], q_upper: str, preferred_exchange: Optional[str]) -> int:
    sym = str(item.get("rawSymbol") or item.get("symbol") or "").upper()
    sym_compact = sym.replace("-", "").replace("_", "").replace("/", "")
    base = str(item.get("base") or "").upper()
    ex = str(item.get("exchange") or "").upper()
    score = 0
    if preferred_exchange and ex == preferred_exchange:
        score += 500
    if sym_compact == q_upper or sym == q_upper or str(item.get("symbol") or "").upper() == q_upper:
        score += 450
    elif sym_compact == f"{q_upper}USDT":
        score += 420
    elif base == q_upper:
        score += 360
    elif base.startswith(q_upper) or sym_compact.startswith(q_upper):
        score += 180
    elif q_upper in sym_compact or q_upper in str(item.get("displaySymbol") or "").upper():
        score += 90
    else:
        return -1
    if any(base.endswith(suf) for suf in ("UP", "DOWN", "3L", "3S", "5L", "5S")) and base != q_upper:
        score -= 120
    if item.get("quote") == "USDT":
        score += 40
    elif item.get("quote") in ("USDC", "FDUSD"):
        score += 20
    # Prefer Binance spot / MEXC spot / Bybit / OKX / Gate slightly over futures/aggregates unless explicit
    ex_bonus = {"BINANCE": 45, "MEXC": 34, "BYBIT": 30, "OKX": 26, "GATE": 22, "BINANCEF": 18, "MEXCF": 16}
    score += ex_bonus.get(ex, 5)
    return score


async def search_keyless_crypto(
    q: str,
    limit: int,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
) -> List[Dict[str, Any]]:
    pref_ex, raw_body = strip_tag_and_prefix(q)
    q_upper = raw_body.upper().replace("/", "").replace("-", "").replace("_", "")
    if not q_upper:
        return []

    async with httpx.AsyncClient(timeout=9.0, headers={"User-Agent": USER_AGENT}) as client:
        catalogs = await asyncio.gather(
            _fetch_binance_spot_catalog(client, cache_get, cache_set),
            _fetch_mexc_spot_catalog(client, cache_get, cache_set),
            _fetch_bybit_spot_catalog(client, cache_get, cache_set),
            _fetch_okx_spot_catalog(client, cache_get, cache_set),
            _fetch_gate_spot_catalog(client, cache_get, cache_set),
            _fetch_binance_futures_catalog(client, cache_get, cache_set),
            _fetch_mexc_futures_catalog(client, cache_get, cache_set),
            return_exceptions=True,
        )

        scored: List[Tuple[int, float, Dict[str, Any]]] = []
        seen_symbols = set()
        for cat in catalogs:
            if not isinstance(cat, list):
                continue
            for item in cat:
                if pref_ex and item.get("exchange") != pref_ex:
                    continue
                s = _score_search_item(item, q_upper, pref_ex)
                if s < 0:
                    continue
                key = str(item["symbol"]).upper()
                if key in seen_symbols:
                    continue
                seen_symbols.add(key)
                scored.append((s, float(item.get("quoteVolume") or 0.0), item))

        # CoinGecko & GeckoTerminal long-tail / DEX lookup when needed
        if len(scored) < 8 or pref_ex in ("CG", "GT"):
            cg_items, gt_items = await asyncio.gather(
                _search_coingecko_and_paprika(client, raw_body, limit=6),
                _search_geckoterminal(client, raw_body, limit=6),
                return_exceptions=True,
            )
            for list_items in (cg_items, gt_items):
                if isinstance(list_items, list):
                    for item in list_items:
                        if pref_ex and item.get("exchange") != pref_ex:
                            continue
                        key = str(item["symbol"]).upper()
                        if key in seen_symbols:
                            continue
                        seen_symbols.add(key)
                        scored.append((45, float(item.get("quoteVolume") or 0.0), item))

    scored.sort(key=lambda row: (row[0], row[1]), reverse=True)
    results: List[Dict[str, Any]] = []
    for _, _, item in scored[:limit]:
        sym_str = str(item["symbol"])
        raw_logo = item.get("logoUrl")
        logo_url = raw_logo.strip() if is_safe_https_image_url(raw_logo) else None
        if not logo_url:
            cg_id = sym_str[3:].strip().lower() if sym_str.upper().startswith("CG:") else None
            logo_url = get_cached_logo_url(
                ticker=str(item.get("base") or ""),
                coin_id=cg_id,
            )
        results.append({
            "symbol": sym_str,
            "displaySymbol": item.get("displaySymbol") or sym_str,
            "nameEn": item.get("nameEn") or f"{item.get('base', sym_str)} ({item.get('exchange', 'Crypto')})",
            "nameAr": item.get("nameAr") or f"{item.get('base', sym_str)} ({item.get('exchange', 'كريبتو')})",
            "assetClass": "crypto",
            "exchange": item.get("exchange") or "CRYPTO",
            "source": item.get("source") or "crypto_proxy",
            "delayed": False,
            "logoUrl": logo_url,
            "price": item.get("price"),
            "changePercent": item.get("changePercent"),
            "quoteVolume": item.get("quoteVolume"),
        })
    return results


async def _search_coingecko_and_paprika(
    client: httpx.AsyncClient, query: str, limit: int = 6
) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    try:
        r = await client.get("https://api.coingecko.com/api/v3/search", params={"query": query})
        if r.status_code == 200:
            coins = (r.json() or {}).get("coins") or []
            for c in coins[:limit]:
                cid = str(c.get("id") or "").strip()
                sym = str(c.get("symbol") or "").upper()
                name = str(c.get("name") or sym)
                logo = str(c.get("large") or c.get("thumb") or "").strip() or None
                if cid and sym:
                    out.append({
                        "symbol": f"CG:{cid}",
                        "displaySymbol": f"{sym}/USD",
                        "base": sym,
                        "quote": "USD",
                        "nameEn": name,
                        "nameAr": name,
                        "exchange": "CG",
                        "source": "coingecko",
                        "logoUrl": logo,
                        "price": None,
                        "changePercent": None,
                        "quoteVolume": 0.0,
                    })
    except Exception:
        pass
    if not out:
        try:
            r = await client.get(
                "https://api.coinpaprika.com/v1/search",
                params={"q": query, "c": "currencies", "limit": str(limit)},
            )
            if r.status_code == 200:
                coins = (r.json() or {}).get("currencies") or []
                for c in coins[:limit]:
                    cid = str(c.get("id") or "").strip()
                    sym = str(c.get("symbol") or "").upper()
                    name = str(c.get("name") or sym)
                    if cid and sym:
                        out.append({
                            "symbol": f"CG:{cid.split('-', 1)[-1]}",
                            "displaySymbol": f"{sym}/USD",
                            "base": sym,
                            "quote": "USD",
                            "nameEn": name,
                            "nameAr": name,
                            "exchange": "CG",
                            "source": "coinpaprika",
                            "logoUrl": f"https://static.coinpaprika.com/coin/{cid}/logo.png",
                            "price": None,
                            "changePercent": None,
                            "quoteVolume": 0.0,
                        })
        except Exception:
            pass
    return out


async def _search_geckoterminal(
    client: httpx.AsyncClient, query: str, limit: int = 6
) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    try:
        r = await client.get(
            "https://api.geckoterminal.com/api/v2/search/pools",
            params={"query": query, "include": "base_token"},
        )
        if r.status_code == 200:
            payload = r.json() or {}
            pools = payload.get("data") or []
            included = payload.get("included") or []
            token_logos: Dict[str, str] = {}
            for inc in included:
                if not isinstance(inc, dict):
                    continue
                tid = str(inc.get("id") or "").strip()
                img = str(((inc.get("attributes") or {}).get("image_url")) or "").strip()
                if tid and img:
                    token_logos[tid] = img
            for p in pools[:limit]:
                attrs = p.get("attributes") or {}
                rels = p.get("relationships") or {}
                rel_net = ((rels.get("network") or {}).get("data") or {}).get("id")
                base_tid = str(((rels.get("base_token") or {}).get("data") or {}).get("id") or "").strip()
                addr = str(attrs.get("address") or "").strip()
                name = str(attrs.get("name") or addr)
                if not rel_net or not addr:
                    continue
                price = _safe_opt_float(attrs.get("base_token_price_usd"))
                chg = _safe_opt_float((attrs.get("price_change_percentage") or {}).get("h24"))
                vol = _safe_float((attrs.get("volume_usd") or {}).get("h24"))
                out.append({
                    "symbol": f"GT:{rel_net}/{addr}",
                    "displaySymbol": f"{name} ({rel_net})",
                    "base": name.split("/")[0].strip().upper(),
                    "quote": "USD",
                    "nameEn": f"{name} DEX",
                    "nameAr": f"{name} (DEX)",
                    "exchange": "GT",
                    "source": "geckoterminal",
                    "logoUrl": token_logos.get(base_tid),
                    "price": price if isinstance(price, float) else None,
                    "changePercent": chg if isinstance(chg, float) else None,
                    "quoteVolume": vol,
                })
    except Exception:
        pass
    return out


# ── Per-Provider Keyless OHLCV & Quote Fetchers ───────────────────────────────

def _pair_variants(raw_body: str) -> Tuple[str, str]:
    base, quote = split_base_quote(raw_body)
    return base, (quote or "USDT")


async def _ohlcv_binance_spot(
    client: httpx.AsyncClient,
    body: str,
    interval: str,
    end_time: Optional[int] = None,
    cache_get: Optional[Callable[[str], Any]] = None,
    cache_set: Optional[Callable[[str, Any, float], None]] = None,
) -> Optional[Dict[str, Any]]:
    if _binance_vision_in_cooldown(cache_get):
        return None
    base, quote = _pair_variants(body)
    if not _PAIR_CHARS_RE.match(base) or not _PAIR_CHARS_RE.match(quote):
        return None
    pair = f"{base}{quote}"
    valid = {"1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"}
    if interval in SUB_MINUTE_INTERVALS:
        req_tf = "1s"
        limit_str = "1000"
    elif interval == "1Y":
        req_tf = "1M"
        limit_str = "300"
    elif interval in valid:
        req_tf = interval
        limit_str = "300"
    else:
        return None
    params: Dict[str, str] = {"symbol": pair, "interval": req_tf, "limit": limit_str}
    if end_time and end_time > 0:
        params["endTime"] = str(int(end_time))
    r = await client.get("https://data-api.binance.vision/api/v3/klines", params=params)
    _mark_binance_vision_cooldown(r.status_code, cache_set)
    if r.status_code == 429:
        _mark_chart_provider_cooldown("BINANCE", _CHART_429_COOLDOWN_SEC)
        return None
    rows = _json_or_none(r)
    if not isinstance(rows, list) or not rows:
        return None
    bars = [_normalize_binance_bar(row) for row in rows]
    if interval in SUB_MINUTE_INTERVALS or interval == "1Y":
        bars = resample_candles(bars, TARGET_SECONDS[interval])
    return {"source": "binance_spot", "resolved_symbol": pair, "candles": bars}


async def _ohlcv_binance_futures(
    client: httpx.AsyncClient, body: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    if interval in SUB_MINUTE_INTERVALS:
        return None
    base, quote = _pair_variants(body)
    if not _PAIR_CHARS_RE.match(base) or not _PAIR_CHARS_RE.match(quote):
        return None
    pair = f"{base}{quote}"
    valid = {"1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"}
    if interval == "1Y":
        req_tf = "1M"
    elif interval in valid:
        req_tf = interval
    else:
        return None
    params: Dict[str, str] = {"symbol": pair, "interval": req_tf, "limit": "300"}
    if end_time and end_time > 0:
        params["endTime"] = str(int(end_time))
    r = await client.get("https://fapi.binance.com/fapi/v1/klines", params=params)
    if r.status_code == 429:
        _mark_chart_provider_cooldown("BINANCEF", _CHART_429_COOLDOWN_SEC)
        return None
    if r.status_code in (451, 403):
        _mark_chart_provider_cooldown("BINANCEF", _CHART_GEO_COOLDOWN_SEC)
        return None
    rows = _json_or_none(r)
    if not isinstance(rows, list) or not rows:
        return None
    bars = [_normalize_binance_bar(row) for row in rows]
    if interval == "1Y":
        bars = resample_candles(bars, TARGET_SECONDS["1Y"])
    return {"source": "binance_futures", "resolved_symbol": f"BINANCEF:{pair}", "candles": bars}


async def _ohlcv_mexc_spot(
    client: httpx.AsyncClient, body: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    if interval in SUB_MINUTE_INTERVALS:
        return None
    base, quote = _pair_variants(body)
    if not _PAIR_CHARS_RE.match(base) or not _PAIR_CHARS_RE.match(quote):
        return None
    pair = f"{base}{quote}"
    tf_map = {
        "1m": ("1m", 60),
        "3m": ("1m", 60),
        "5m": ("5m", 300),
        "15m": ("15m", 900),
        "30m": ("30m", 1800),
        "1h": ("60m", 3600),
        "2h": ("60m", 3600),
        "4h": ("4h", 14400),
        "6h": ("60m", 3600),
        "8h": ("4h", 14400),
        "12h": ("4h", 14400),
        "1d": ("1d", 86400),
        "3d": ("1d", 86400),
        "1w": ("1W", 604800),
        "1M": ("1M", 2592000),
        "1Y": ("1M", 2592000),
    }
    mexc_tf, base_sec = tf_map.get(interval, ("60m", 3600))
    params: Dict[str, str] = {"symbol": pair, "interval": mexc_tf, "limit": "300"}
    if end_time and end_time > 0:
        params["endTime"] = str(int(end_time))
    r = await client.get("https://api.mexc.com/api/v3/klines", params=params)
    if r.status_code == 429:
        _mark_chart_provider_cooldown("MEXC", _CHART_429_COOLDOWN_SEC)
        return None
    rows = _json_or_none(r)
    if not isinstance(rows, list) or not rows:
        return None
    bars = [_normalize_binance_bar(row) for row in rows]
    res_sec = _should_resample(base_sec, interval)
    if res_sec:
        bars = resample_candles(bars, res_sec)
    return {"source": "mexc_spot", "resolved_symbol": f"MEXC:{pair}", "candles": bars}


async def _ohlcv_mexc_futures(
    client: httpx.AsyncClient, body: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    if interval in SUB_MINUTE_INTERVALS:
        return None
    base, quote = _pair_variants(body)
    contract = f"{base}_{quote}"
    if not _MEXC_CONTRACT_RE.match(contract):
        return None
    tf_map = {
        "1m": ("Min1", 60),
        "3m": ("Min1", 60),
        "5m": ("Min5", 300),
        "15m": ("Min15", 900),
        "30m": ("Min30", 1800),
        "1h": ("Min60", 3600),
        "2h": ("Min60", 3600),
        "4h": ("Hour4", 14400),
        "6h": ("Min60", 3600),
        "8h": ("Hour8", 28800),
        "12h": ("Hour4", 14400),
        "1d": ("Day1", 86400),
        "3d": ("Day1", 86400),
        "1w": ("Week1", 604800),
        "1M": ("Month1", 2592000),
        "1Y": ("Month1", 2592000),
    }
    mexc_tf, base_sec = tf_map.get(interval, ("Min60", 3600))
    r = await client.get(
        f"https://contract.mexc.com/api/v1/contract/kline/{contract}",
        params={"interval": mexc_tf},
    )
    if r.status_code == 429:
        _mark_chart_provider_cooldown("MEXCF", _CHART_429_COOLDOWN_SEC)
        return None
    if r.status_code != 200:
        return None
    payload = r.json() or {}
    if not payload.get("success"):
        return None
    data = payload.get("data") or {}
    times = data.get("time") or []
    opens = data.get("open") or []
    highs = data.get("high") or []
    lows = data.get("low") or []
    closes = data.get("close") or []
    vols = data.get("vol") or []
    bars: List[Dict[str, Any]] = []
    for i in range(min(len(times), len(opens), len(highs), len(lows), len(closes))):
        t = int(times[i])
        bars.append({
            "timestamp": t * 1000 if t < 10**12 else t,
            "open": float(opens[i]),
            "high": float(highs[i]),
            "low": float(lows[i]),
            "close": float(closes[i]),
            "volume": float(vols[i]) if i < len(vols) else 0.0,
        })
    if not bars:
        return None
    bars.sort(key=lambda b: b["timestamp"])
    if end_time and end_time > 0:
        bars = [b for b in bars if b["timestamp"] <= end_time]
    res_sec = _should_resample(base_sec, interval)
    if res_sec:
        bars = resample_candles(bars, res_sec)
    return {"source": "mexc_futures", "resolved_symbol": f"MEXCF:{contract}", "candles": bars[-300:]} if bars else None


async def _ohlcv_bybit(
    client: httpx.AsyncClient, body: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    if interval in SUB_MINUTE_INTERVALS:
        return None
    base, quote = _pair_variants(body)
    if not _PAIR_CHARS_RE.match(base) or not _PAIR_CHARS_RE.match(quote):
        return None
    pair = f"{base}{quote}"
    tf_map = {
        "1m": ("1", 60),
        "3m": ("3", 180),
        "5m": ("5", 300),
        "15m": ("15", 900),
        "30m": ("30", 1800),
        "1h": ("60", 3600),
        "2h": ("120", 7200),
        "4h": ("240", 14400),
        "6h": ("360", 21600),
        "8h": ("240", 14400),
        "12h": ("720", 43200),
        "1d": ("D", 86400),
        "3d": ("D", 86400),
        "1w": ("W", 604800),
        "1M": ("M", 2592000),
        "1Y": ("M", 2592000),
    }
    bb_tf, base_sec = tf_map.get(interval, ("60", 3600))
    for category in ("spot", "linear"):
        bb_params: Dict[str, str] = {"category": category, "symbol": pair, "interval": bb_tf, "limit": "300"}
        if end_time and end_time > 0:
            bb_params["end"] = str(int(end_time))
        r = await client.get(
            "https://api.bybit.com/v5/market/kline",
            params=bb_params,
        )
        if r.status_code == 429:
            _mark_chart_provider_cooldown("BYBIT", _CHART_429_COOLDOWN_SEC)
            return None
        j = _json_or_none(r)
        if not isinstance(j, dict) or j.get("retCode") != 0:
            continue
        rows = (j.get("result") or {}).get("list") or []
        if not rows:
            continue
        bars = [_normalize_binance_bar(row) for row in reversed(rows)]
        bars.sort(key=lambda b: b["timestamp"])
        res_sec = _should_resample(base_sec, interval)
        if res_sec:
            bars = resample_candles(bars, res_sec)
        return {"source": f"bybit_{category}", "resolved_symbol": f"BYBIT:{pair}", "candles": bars}
    return None


async def _ohlcv_okx(
    client: httpx.AsyncClient, body: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    if interval in SUB_MINUTE_INTERVALS:
        return None
    base, quote = _pair_variants(body)
    if not _PAIR_CHARS_RE.match(base) or not _PAIR_CHARS_RE.match(quote):
        return None
    inst = f"{base}-{quote}"
    tf_map = {
        "1m": ("1m", 60),
        "3m": ("3m", 180),
        "5m": ("5m", 300),
        "15m": ("15m", 900),
        "30m": ("30m", 1800),
        "1h": ("1H", 3600),
        "2h": ("2H", 7200),
        "4h": ("4H", 14400),
        "6h": ("6Hutc", 21600),
        "8h": ("4H", 14400),
        "12h": ("12Hutc", 43200),
        "1d": ("1Dutc", 86400),
        "3d": ("1Dutc", 86400),
        "1w": ("1Wutc", 604800),
        "1M": ("1Mutc", 2592000),
        "1Y": ("1Mutc", 2592000),
    }
    okx_tf, base_sec = tf_map.get(interval, ("1H", 3600))
    for suffix_inst in (inst, f"{inst}-SWAP"):
        okx_params: Dict[str, str] = {"instId": suffix_inst, "bar": okx_tf, "limit": "300"}
        if end_time and end_time > 0:
            okx_params["after"] = str(int(end_time))
        r = await client.get(
            "https://www.okx.com/api/v5/market/candles",
            params=okx_params,
        )
        if r.status_code == 429:
            _mark_chart_provider_cooldown("OKX", _CHART_429_COOLDOWN_SEC)
            return None
        j = _json_or_none(r)
        if not isinstance(j, dict) or j.get("code") != "0":
            continue
        rows = j.get("data") or []
        if not rows:
            continue
        bars = [_normalize_binance_bar(row) for row in reversed(rows)]
        bars.sort(key=lambda b: b["timestamp"])
        res_sec = _should_resample(base_sec, interval)
        if res_sec:
            bars = resample_candles(bars, res_sec)
        return {"source": "okx", "resolved_symbol": f"OKX:{suffix_inst}", "candles": bars}
    return None


async def _ohlcv_gate(
    client: httpx.AsyncClient, body: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    if interval in SUB_MINUTE_INTERVALS:
        return None
    base, quote = _pair_variants(body)
    if not _PAIR_CHARS_RE.match(base) or not _PAIR_CHARS_RE.match(quote):
        return None
    pair = f"{base}_{quote}"
    tf_map = {
        "1m": ("1m", 60),
        "3m": ("1m", 60),
        "5m": ("5m", 300),
        "15m": ("15m", 900),
        "30m": ("30m", 1800),
        "1h": ("1h", 3600),
        "2h": ("1h", 3600),
        "4h": ("4h", 14400),
        "6h": ("1h", 3600),
        "8h": ("8h", 28800),
        "12h": ("4h", 14400),
        "1d": ("1d", 86400),
        "3d": ("1d", 86400),
        "1w": ("7d", 604800),
        "1M": ("30d", 2592000),
        "1Y": ("30d", 2592000),
    }
    gate_tf, base_sec = tf_map.get(interval, ("1h", 3600))
    gate_params: Dict[str, str] = {"currency_pair": pair, "interval": gate_tf, "limit": "300"}
    if end_time and end_time > 0:
        gate_params["to"] = str(int(end_time // 1000))
    r = await client.get(
        "https://api.gateio.ws/api/v4/spot/candlesticks",
        params=gate_params,
    )
    rows = _json_or_none(r)
    if not isinstance(rows, list) or not rows:
        return None
    # Gate.io row format: [timestamp_s, quote_volume, close, high, low, open, base_volume, is_closed]
    bars: List[Dict[str, Any]] = []
    for row in rows:
        if len(row) < 6:
            continue
        ts = int(row[0])
        bars.append({
            "timestamp": ts * 1000 if ts < 10**12 else ts,
            "open": float(row[5]),
            "high": float(row[3]),
            "low": float(row[4]),
            "close": float(row[2]),
            "volume": float(row[6]) if len(row) > 6 else float(row[1]),
        })
    if not bars:
        return None
    bars.sort(key=lambda b: b["timestamp"])
    res_sec = _should_resample(base_sec, interval)
    if res_sec:
        bars = resample_candles(bars, res_sec)
    return {"source": "gate_spot", "resolved_symbol": f"GATE:{pair}", "candles": bars}


async def _ohlcv_coingecko(
    client: httpx.AsyncClient, coin_id_or_sym: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    if interval in SUB_MINUTE_INTERVALS:
        return None
    raw = coin_id_or_sym.strip()
    if not raw:
        return None
    days = "1" if interval in ("1m", "3m", "5m", "15m", "30m") else "30" if interval in ("1h", "2h", "4h", "6h", "8h", "12h") else "365"
    coin_id = raw.lower()

    async def _fetch_cg_bars(cid: str) -> Optional[List[Any]]:
        if not _COINGECKO_ID_RE.match(cid):
            return None
        res = await client.get(
            f"https://api.coingecko.com/api/v3/coins/{cid}/ohlc",
            params={"vs_currency": "usd", "days": days},
        )
        rows = _json_or_none(res)
        return rows if isinstance(rows, list) and rows else None

    raw_rows: Optional[List[Any]] = None
    if not raw.isupper():
        raw_rows = await _fetch_cg_bars(coin_id)

    if raw_rows is None:
        base, _ = split_base_quote(raw)
        sr = await client.get("https://api.coingecko.com/api/v3/search", params={"query": base or raw})
        if sr.status_code == 200:
            coins = (sr.json() or {}).get("coins") or []
            exact = next((c for c in coins if str(c.get("symbol") or "").upper() == base), None)
            pick = exact or (coins[0] if coins else None)
            if pick and pick.get("id"):
                coin_id = str(pick["id"])
                raw_rows = await _fetch_cg_bars(coin_id)

    if not raw_rows:
        return None
    bars = [
        {
            "timestamp": int(row[0]),
            "open": float(row[1]),
            "high": float(row[2]),
            "low": float(row[3]),
            "close": float(row[4]),
            "volume": 0.0,
        }
        for row in raw_rows
        if len(row) >= 5
    ]
    if not bars:
        return None
    bars.sort(key=lambda b: b["timestamp"])
    if end_time and end_time > 0:
        bars = [b for b in bars if b["timestamp"] <= end_time]
        if not bars:
            return None
    return {"source": "coingecko", "resolved_symbol": f"CG:{coin_id}", "candles": bars}


async def _ohlcv_geckoterminal(
    client: httpx.AsyncClient, pool_or_sym: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    if interval in SUB_MINUTE_INTERVALS:
        return None
    network = ""
    address = ""
    if "/" in pool_or_sym:
        parts = pool_or_sym.split("/", 1)
        network, address = parts[0].strip().lower(), parts[1].strip()
    else:
        base, _ = split_base_quote(pool_or_sym)
        sr = await client.get("https://api.geckoterminal.com/api/v2/search/pools", params={"query": base})
        if sr.status_code == 200:
            pools = (sr.json() or {}).get("data") or []
            if pools:
                attrs = pools[0].get("attributes") or {}
                network = str((((pools[0].get("relationships") or {}).get("network") or {}).get("data") or {}).get("id") or "")
                address = str(attrs.get("address") or "")
    if not network or not address:
        return None
    if not _GT_NETWORK_RE.match(network) or not _GT_ADDR_RE.match(address):
        return None

    if interval in ("1m", "3m", "5m", "15m", "30m"):
        gt_tf, agg = ("minute", "5" if interval in ("3m", "5m") else "15" if interval == "15m" else "1")
    elif interval in ("1h", "2h", "4h", "6h", "8h", "12h"):
        gt_tf, agg = ("hour", "4" if interval in ("4h", "6h", "8h", "12h") else "1")
    else:
        gt_tf, agg = ("day", "1")

    gt_params: Dict[str, str] = {"aggregate": agg, "limit": "300"}
    if end_time and end_time > 0:
        gt_params["before_timestamp"] = str(int(end_time // 1000))
    r = await client.get(
        f"https://api.geckoterminal.com/api/v2/networks/{network}/pools/{address}/ohlcv/{gt_tf}",
        params=gt_params,
    )
    if r.status_code != 200:
        return None
    rows = (((r.json() or {}).get("data") or {}).get("attributes") or {}).get("ohlcv_list") or []
    if not rows:
        return None
    bars = [
        {
            "timestamp": int(row[0]) * 1000 if int(row[0]) < 10**12 else int(row[0]),
            "open": float(row[1]),
            "high": float(row[2]),
            "low": float(row[3]),
            "close": float(row[4]),
            "volume": float(row[5]) if len(row) > 5 else 0.0,
        }
        for row in reversed(rows)
        if len(row) >= 5
    ]
    if not bars:
        return None
    bars.sort(key=lambda b: b["timestamp"])
    return {"source": "geckoterminal", "resolved_symbol": f"GT:{network}/{address}", "candles": bars}


async def _ohlcv_kucoin(
    client: httpx.AsyncClient, body: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    base, quote = split_base_quote(body)
    if not base or not quote:
        return None
    pair = f"{base}-{quote}"
    tf_map = {
        "1m": "1min", "3m": "3min", "5m": "5min", "15m": "15min", "30m": "30min",
        "1h": "1hour", "2h": "2hour", "4h": "4hour", "6h": "6hour", "8h": "8hour", "12h": "12hour",
        "1d": "1day", "1w": "1week",
    }
    k_tf = tf_map.get(interval, "1hour")
    params: Dict[str, Any] = {"symbol": pair, "type": k_tf}
    if end_time:
        params["endAt"] = str(int(end_time // 1000))
    r = await client.get("https://api.kucoin.com/api/v1/market/candles", params=params)
    data = (_json_or_none(r) or {}).get("data") or []
    bars = [
        {
            "timestamp": int(float(row[0])) * 1000,
            "open": float(row[1]),
            "close": float(row[2]),
            "high": float(row[3]),
            "low": float(row[4]),
            "volume": float(row[5]) if len(row) > 5 else 0.0,
        }
        for row in reversed(data[:300])
        if len(row) >= 5
    ]
    if not bars:
        return None
    return {"source": "kucoin", "resolved_symbol": f"KUCOIN:{pair}", "candles": bars}


async def _ohlcv_bitget(
    client: httpx.AsyncClient, body: str, interval: str, end_time: Optional[int] = None
) -> Optional[Dict[str, Any]]:
    base, quote = split_base_quote(body)
    if not base or not quote:
        return None
    pair = f"{base}{quote}"
    tf_map = {
        "1m": "1min", "3m": "3min", "5m": "5min", "15m": "15min", "30m": "30min",
        "1h": "1h", "4h": "4h", "6h": "6h", "12h": "12h", "1d": "1day", "1w": "1week",
    }
    b_tf = tf_map.get(interval, "1h")
    params: Dict[str, Any] = {"symbol": pair, "granularity": b_tf, "limit": "300"}
    if end_time:
        params["endTime"] = str(int(end_time))
    r = await client.get("https://api.bitget.com/api/v2/spot/market/candles", params=params)
    data = (_json_or_none(r) or {}).get("data") or []
    bars = [
        {
            "timestamp": int(row[0]),
            "open": float(row[1]),
            "high": float(row[2]),
            "low": float(row[3]),
            "close": float(row[4]),
            "volume": float(row[5]) if len(row) > 5 else 0.0,
        }
        for row in data[:300]
        if len(row) >= 5
    ]
    if not bars:
        return None
    bars.sort(key=lambda b: b["timestamp"])
    return {"source": "bitget", "resolved_symbol": f"BITGET:{pair}", "candles": bars}


_EXCHANGE_OHLCV_MAP = {
    "BINANCE": _ohlcv_binance_spot,
    "BINANCEF": _ohlcv_binance_futures,
    "MEXC": _ohlcv_mexc_spot,
    "MEXCF": _ohlcv_mexc_futures,
    "BYBIT": _ohlcv_bybit,
    "OKX": _ohlcv_okx,
    "GATE": _ohlcv_gate,
    "KUCOIN": lambda c, b, iv, et=None: _ohlcv_kucoin(c, b, iv, et),
    "BITGET": lambda c, b, iv, et=None: _ohlcv_bitget(c, b, iv, et),
    "CG": _ohlcv_coingecko,
    "GT": _ohlcv_geckoterminal,
}


async def fetch_keyless_crypto_ohlcv(
    symbol: str,
    interval: str,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
    end_time: Optional[int] = None,
) -> Optional[Dict[str, Any]]:
    pref_ex, body = strip_tag_and_prefix(symbol)
    if not body:
        return None
    cache_key = f"kcrypto_ohlcv:{pref_ex or 'AUTO'}:{body}:{interval}:{int(end_time or 0)}"
    cached = cache_get(cache_key)
    if cached is not None:
        return cached

    def _record_status_cooldown(pname: str, status_code: Optional[int]) -> None:
        if status_code == 429:
            _mark_chart_provider_cooldown(pname, _CHART_429_COOLDOWN_SEC)
        elif status_code in (451, 403) and pname == "BINANCEF":
            _mark_chart_provider_cooldown(pname, _CHART_GEO_COOLDOWN_SEC)

    res: Optional[Dict[str, Any]] = None
    async with _get_chart_fast_lane_client() as client:
        async def _try_provider(pname: str, fn: Callable[..., Any]) -> Optional[Dict[str, Any]]:
            if _chart_provider_in_cooldown(pname):
                return None
            try:
                if pname == "BINANCE":
                    return await _ohlcv_binance_spot(
                        client, body, interval, end_time, cache_get=cache_get, cache_set=cache_set
                    )
                return await fn(client, body, interval, end_time)
            except httpx.TimeoutException:
                _mark_chart_provider_cooldown(pname, _CHART_TIMEOUT_COOLDOWN_SEC)
                return None
            except httpx.HTTPStatusError as exc:
                _record_status_cooldown(pname, exc.response.status_code if exc.response is not None else None)
                return None
            except Exception:
                return None

        if pref_ex and pref_ex in _EXCHANGE_OHLCV_MAP:
            res = await _try_provider(pref_ex, _EXCHANGE_OHLCV_MAP[pref_ex])
            # Fast multi-exchange failover if explicitly prefixed exchange is rate-limited/down
            if not res or not res.get("candles"):
                for alt_name, alt_fn in (
                    ("BYBIT", _ohlcv_bybit),
                    ("BINANCE", _ohlcv_binance_spot),
                    ("OKX", _ohlcv_okx),
                    ("MEXC", _ohlcv_mexc_spot),
                ):
                    if alt_name == pref_ex:
                        continue
                    candidate = await _try_provider(alt_name, alt_fn)
                    if candidate and candidate.get("candles"):
                        res = candidate
                        break
        else:
            route_key = f"kroute:{body}"
            cached_provider = cache_get(route_key)
            # Prioritize globally fast, non-geo-blocked exchanges ahead of BINANCEF
            waterfall = [
                ("BINANCE", _ohlcv_binance_spot),
                ("BYBIT", _ohlcv_bybit),
                ("OKX", _ohlcv_okx),
                ("MEXC", _ohlcv_mexc_spot),
                ("MEXCF", _ohlcv_mexc_futures),
                ("BINANCEF", _ohlcv_binance_futures),
                ("GATE", _ohlcv_gate),
                ("CG", _ohlcv_coingecko),
                ("GT", _ohlcv_geckoterminal),
            ]
            if cached_provider:
                waterfall.sort(key=lambda item: 0 if item[0] == cached_provider else 1)
            for pname, fn in waterfall:
                candidate = await _try_provider(pname, fn)
                if candidate and candidate.get("candles"):
                    res = candidate
                    cache_set(route_key, pname, 1800.0)
                    break

    if not res or not res.get("candles"):
        # Stale-while-revalidate fallback on transient upstream errors / 429 storms
        stale = _chart_stale_get(cache_key)
        if stale is not None:
            return {**stale, "stale": True}
        return None

    payload = {
        "symbol": symbol.split("#", 1)[0].strip(),
        "resolvedSymbol": res.get("resolved_symbol") or symbol,
        "interval": interval,
        "asset_class": "crypto",
        "delayed": False,
        "source": res["source"],
        "candles": res["candles"],
    }
    ttl = chart_kline_cache_ttl(interval)
    cache_set(cache_key, payload, ttl)
    _chart_stale_set(cache_key, payload)
    return payload


async def fetch_keyless_crypto_quote(
    symbol: str,
    cache_get: Callable[[str], Any],
    cache_set: Callable[[str, Any, float], None],
) -> Optional[Dict[str, Any]]:
    pref_ex, body = strip_tag_and_prefix(symbol)
    clean = symbol.split("#", 1)[0].strip()
    cache_key = f"kcrypto_q:{clean}"
    cached = cache_get(cache_key)
    if cached is not None:
        return cached

    base, quote = _pair_variants(body)
    pair = f"{base}{quote}"
    quote_out: Optional[Dict[str, Any]] = None

    async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": USER_AGENT}) as client:
        async def _try_binance_spot() -> Optional[Dict[str, Any]]:
            if _binance_vision_in_cooldown(cache_get):
                return None
            r = await client.get("https://data-api.binance.vision/api/v3/ticker/24hr", params={"symbol": pair})
            _mark_binance_vision_cooldown(r.status_code, cache_set)
            row = _json_or_none(r)
            if not isinstance(row, dict):
                return None
            price = _safe_float(row.get("lastPrice"))
            if price <= 0:
                return None
            return {
                "symbol": clean,
                "nameEn": f"{base} ({quote})",
                "nameAr": f"{base} ({quote})",
                "price": price,
                "change": _safe_float(row.get("priceChange")),
                "changePercent": _safe_float(row.get("priceChangePercent")),
                "high": _safe_float(row.get("highPrice"), price),
                "low": _safe_float(row.get("lowPrice"), price),
                "volume": _safe_float(row.get("volume")),
                "quoteVolume": _safe_float(row.get("quoteVolume")),
                "delayed": False,
                "source": "binance_spot",
            }

        async def _try_binance_fut() -> Optional[Dict[str, Any]]:
            r = await client.get("https://fapi.binance.com/fapi/v1/ticker/24hr", params={"symbol": pair})
            if r.status_code != 200:
                return None
            row = r.json() or {}
            price = _safe_float(row.get("lastPrice"))
            if price <= 0:
                return None
            return {
                "symbol": clean,
                "nameEn": f"{base}/{quote} Futures",
                "nameAr": f"{base}/{quote} عقود",
                "price": price,
                "change": _safe_float(row.get("priceChange")),
                "changePercent": _safe_float(row.get("priceChangePercent")),
                "high": _safe_float(row.get("highPrice"), price),
                "low": _safe_float(row.get("lowPrice"), price),
                "volume": _safe_float(row.get("volume")),
                "quoteVolume": _safe_float(row.get("quoteVolume")),
                "delayed": False,
                "source": "binance_futures",
            }

        async def _try_mexc_spot() -> Optional[Dict[str, Any]]:
            # 1) Serve from shared 12s single-flight bulk cache first (1 upstream call total)
            bulk_q = await lookup_mexc_bulk_quote(clean, prefer_futures=False, client=client)
            if bulk_q:
                return bulk_q
            # 2) Fallback to single-symbol MEXC only on cache miss/error
            r = await client.get("https://api.mexc.com/api/v3/ticker/24hr", params={"symbol": pair})
            if r.status_code != 200:
                return None
            row = r.json() or {}
            if isinstance(row, list):
                row = row[0] if row else {}
            return _format_mexc_spot_quote(clean, base, quote, row)

        async def _try_mexc_fut() -> Optional[Dict[str, Any]]:
            # 1) Serve from shared 12s single-flight bulk futures cache first
            bulk_q = await lookup_mexc_bulk_quote(clean, prefer_futures=True, client=client)
            if bulk_q:
                return bulk_q
            # 2) Fallback to single-symbol MEXC futures only on cache miss/error
            contract = f"{base}_{quote}"
            r = await client.get("https://contract.mexc.com/api/v1/contract/ticker", params={"symbol": contract})
            if r.status_code != 200:
                return None
            row = (r.json() or {}).get("data") or {}
            return _format_mexc_fut_quote(clean, base, quote, row)

        async def _try_bybit() -> Optional[Dict[str, Any]]:
            for cat in ("spot", "linear"):
                r = await client.get("https://api.bybit.com/v5/market/tickers", params={"category": cat, "symbol": pair})
                if r.status_code != 200:
                    continue
                rows = ((r.json() or {}).get("result") or {}).get("list") or []
                if not rows:
                    continue
                row = rows[0]
                price = _safe_float(row.get("lastPrice"))
                if price <= 0:
                    continue
                chg_pct = _safe_float(row.get("price24hPcnt")) * 100.0
                return {
                    "symbol": clean,
                    "nameEn": f"{base}/{quote} (Bybit)",
                    "nameAr": f"{base}/{quote} (بايبت)",
                    "price": price,
                    "change": price * (chg_pct / 100.0),
                    "changePercent": chg_pct,
                    "high": _safe_float(row.get("highPrice24h"), price),
                    "low": _safe_float(row.get("lowPrice24h"), price),
                    "volume": _safe_float(row.get("volume24h")),
                    "quoteVolume": _safe_float(row.get("turnover24h")),
                    "delayed": False,
                    "source": f"bybit_{cat}",
                }
            return None

        async def _try_okx() -> Optional[Dict[str, Any]]:
            inst = f"{base}-{quote}"
            r = await client.get("https://www.okx.com/api/v5/market/ticker", params={"instId": inst})
            if r.status_code != 200:
                return None
            rows = (r.json() or {}).get("data") or []
            if not rows:
                return None
            row = rows[0]
            price = _safe_float(row.get("last"))
            if price <= 0:
                return None
            open24 = _safe_float(row.get("open24h"), price)
            chg = price - open24
            chg_pct = (chg / open24 * 100.0) if open24 > 0 else 0.0
            return {
                "symbol": clean,
                "nameEn": f"{base}/{quote} (OKX)",
                "nameAr": f"{base}/{quote} (OKX)",
                "price": price,
                "change": chg,
                "changePercent": chg_pct,
                "high": _safe_float(row.get("high24h"), price),
                "low": _safe_float(row.get("low24h"), price),
                "volume": _safe_float(row.get("vol24h")),
                "quoteVolume": _safe_float(row.get("volCcy24h")),
                "delayed": False,
                "source": "okx",
            }

        async def _try_gate() -> Optional[Dict[str, Any]]:
            gpair = f"{base}_{quote}"
            r = await client.get("https://api.gateio.ws/api/v4/spot/tickers", params={"currency_pair": gpair})
            rows = _json_or_none(r)
            if not isinstance(rows, list) or not rows:
                return None
            row = rows[0]
            price = _safe_float(row.get("last"))
            if price <= 0:
                return None
            chg_pct = _safe_float(row.get("change_percentage"))
            return {
                "symbol": clean,
                "nameEn": f"{base}/{quote} (Gate.io)",
                "nameAr": f"{base}/{quote} (Gate.io)",
                "price": price,
                "change": price * (chg_pct / 100.0),
                "changePercent": chg_pct,
                "high": _safe_float(row.get("high_24h"), price),
                "low": _safe_float(row.get("low_24h"), price),
                "volume": _safe_float(row.get("base_volume")),
                "quoteVolume": _safe_float(row.get("quote_volume")),
                "delayed": False,
                "source": "gate_spot",
            }

        async def _try_kucoin() -> Optional[Dict[str, Any]]:
            kpair = f"{base}-{quote}"
            r = await client.get("https://api.kucoin.com/api/v1/market/stats", params={"symbol": kpair})
            data = (_json_or_none(r) or {}).get("data") or {}
            price = _safe_float(data.get("last"))
            if price <= 0:
                return None
            chg_pct = _safe_float(data.get("changeRate")) * 100.0
            return {
                "symbol": f"KUCOIN:{kpair}",
                "nameEn": f"{base}/{quote} (KuCoin)",
                "nameAr": f"{base}/{quote} (KuCoin)",
                "price": price,
                "change": price * (chg_pct / 100.0),
                "changePercent": chg_pct,
                "high": _safe_float(data.get("high"), price),
                "low": _safe_float(data.get("low"), price),
                "volume": _safe_float(data.get("vol")),
                "quoteVolume": _safe_float(data.get("volValue")),
                "delayed": False,
                "source": "kucoin_spot",
            }

        async def _try_bitget() -> Optional[Dict[str, Any]]:
            r = await client.get("https://api.bitget.com/api/v2/spot/market/tickers", params={"symbol": pair})
            rows = (_json_or_none(r) or {}).get("data") or []
            if not rows:
                return None
            row = rows[0]
            price = _safe_float(row.get("lastPr"))
            if price <= 0:
                return None
            chg_pct = _safe_float(row.get("change24h")) * 100.0
            return {
                "symbol": f"BITGET:{pair}",
                "nameEn": f"{base}/{quote} (Bitget)",
                "nameAr": f"{base}/{quote} (Bitget)",
                "price": price,
                "change": price * (chg_pct / 100.0),
                "changePercent": chg_pct,
                "high": _safe_float(row.get("high24h"), price),
                "low": _safe_float(row.get("low24h"), price),
                "volume": _safe_float(row.get("baseVolume")),
                "quoteVolume": _safe_float(row.get("quoteVolume")),
                "delayed": False,
                "source": "bitget_spot",
            }

        providers = {
            "BINANCE": _try_binance_spot,
            "BINANCEF": _try_binance_fut,
            "MEXC": _try_mexc_spot,
            "MEXCF": _try_mexc_fut,
            "BYBIT": _try_bybit,
            "OKX": _try_okx,
            "GATE": _try_gate,
            "KUCOIN": _try_kucoin,
            "BITGET": _try_bitget,
        }
        if pref_ex in ("CG", "GT"):
            # Direct CG/GT resolution — skip probing centralized CEX orderbooks
            quote_out = None
        elif pref_ex and pref_ex in providers:
            try:
                quote_out = await providers[pref_ex]()
            except Exception:
                quote_out = None
        else:
            for pname in ("BINANCE", "BINANCEF", "MEXC", "MEXCF", "BYBIT", "OKX", "GATE"):
                try:
                    cand = await providers[pname]()
                except Exception:
                    cand = None
                if cand:
                    quote_out = cand
                    break

        if not quote_out:
            # Final fallback: compute latest bar quote from OHLCV waterfall (includes CoinGecko & GeckoTerminal)
            try:
                ohlcv = await fetch_keyless_crypto_ohlcv(clean, "1h", cache_get, cache_set)
                bars = (ohlcv or {}).get("candles") or []
                if bars:
                    last = bars[-1]
                    prev = bars[-2] if len(bars) >= 2 else last
                    price = float(last["close"])
                    pclose = float(prev["close"]) or price
                    chg = price - pclose
                    display_title = body if pref_ex in ("CG", "GT") else base
                    rolling_qv = sum(float(b.get("volume") or 0.0) * float(b.get("close") or price) for b in bars[-24:])
                    quote_out = {
                        "symbol": clean,
                        "nameEn": display_title,
                        "nameAr": display_title,
                        "price": price,
                        "change": chg,
                        "changePercent": (chg / pclose * 100.0) if pclose else 0.0,
                        "high": float(last["high"]),
                        "low": float(last["low"]),
                        "volume": float(last.get("volume") or 0.0),
                        "quoteVolume": rolling_qv,
                        "delayed": False,
                        "source": ohlcv.get("source") or "crypto_proxy",
                    }
            except Exception:
                quote_out = None

    if quote_out:
        cache_set(cache_key, quote_out, 30.0)
    return quote_out
