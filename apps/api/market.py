"""Yahoo Finance market-data proxy with an in-memory TTL cache.

$0 multi-market expansion: no paid API key. Crypto symbols are served live by
Binance Vision in the browser; every other asset class (forex, US stocks,
metals/energy, indices, EGX) is proxied here from Yahoo Finance's public
chart endpoint and served with a short TTL cache to stay within rate limits and
Render's 512 MB memory budget.
"""

import asyncio
import calendar
import json
import os
import re
import sys
import time
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone
import math
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import httpx
from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request

from auth_core import (
    INTRO_PREVIEW_RATE_BUCKETS,
    MARKET_RATE_BUCKETS,
    check_sliding_window,
    extract_client_ip,
    get_site_config,
)
from crypto_providers import (
    SUB_MINUTE_INTERVALS,
    chart_kline_cache_ttl,
    clear_mexc_bulk_caches,
    close_chart_http_client,
    fetch_keyless_crypto_ohlcv,
    fetch_keyless_crypto_quote,
    fetch_mexc_futures_bulk_tickers,
    fetch_mexc_spot_bulk_tickers,
    lookup_mexc_bulk_quote,
    search_keyless_crypto,
    split_base_quote,
    strip_tag_and_prefix,
)
from interactive_priority import interactive_chart_request

router = APIRouter(prefix="/api/v1/market", tags=["market"])

_YAHOO_SYM_RE = re.compile(r"^[A-Za-z0-9.^=_-]{1,32}$")
INTRO_PREVIEW_STRIP_SYMBOLS = ("BTCUSDT", "ETHUSDT", "SOLUSDT", "GC=F", "EURUSD=X", "BTC.D", "TOTAL")
INTRO_PREVIEW_CHART_SYMBOLS = ("BTCUSDT", "ETHUSDT", "SOLUSDT", "BTC.D", "TOTAL", "GC=F", "EURUSD=X")


def _validate_yahoo_symbol(sym: str) -> str:
    clean = (sym or "").strip()
    if not _YAHOO_SYM_RE.match(clean) or ".." in clean:
        raise HTTPException(status_code=400, detail="Invalid market symbol")
    return clean


async def _require_market_access_impl(
    request: Request,
    authorization: Optional[str],
    user_limit: int = 120,
    ip_limit: int = 90,
    bucket_prefix: str = "mkt",
) -> Optional[Dict[str, Any]]:
    main_mod = sys.modules.get("main")
    supa_url = getattr(main_mod, "SUPABASE_URL", "") if main_mod else ""
    srv_key = getattr(main_mod, "SUPABASE_SERVICE_ROLE_KEY", "") if main_mod else ""
    anon_key = getattr(main_mod, "SUPABASE_ANON_KEY", "") if main_mod else ""
    client_ip = extract_client_ip(request.headers, request.client.host if request.client else None)

    if supa_url and (srv_key or anon_key) and main_mod is not None:
        cfg = await get_site_config(supa_url, srv_key, anon_key)
        flags = cfg.get("feature_flags_json") or {}
        if not flags.get("public_market_api", False):
            req_active = getattr(main_mod, "require_active_user", None)
            verify_jwt = getattr(main_mod, "verify_supabase_jwt", None)
            overrides = getattr(getattr(main_mod, "app", None), "dependency_overrides", {}) or {}
            if req_active in overrides:
                fn = overrides[req_active]
                res = fn()
                tok = await res if asyncio.iscoroutine(res) else res
            elif req_active is not None:
                if verify_jwt in overrides:
                    fn = overrides[verify_jwt]
                    res = fn()
                    base_tok = await res if asyncio.iscoroutine(res) else res
                elif verify_jwt is not None:
                    base_tok = await asyncio.to_thread(verify_jwt, authorization)
                else:
                    raise HTTPException(status_code=401, detail="Authentication required")
                tok = await req_active(authorization=authorization, token=base_tok)
            else:
                raise HTTPException(status_code=401, detail="Authentication required")
            uid = str((tok or {}).get("sub") or client_ip)
            check_sliding_window(MARKET_RATE_BUCKETS, f"{bucket_prefix}_u:{uid}", user_limit, 60.0, "Market rate limit exceeded")
            return tok

    check_sliding_window(MARKET_RATE_BUCKETS, f"{bucket_prefix}_ip:{client_ip}", ip_limit, 60.0, "Market rate limit exceeded")
    return None


async def _require_market_access(
    request: Request,
    authorization: Optional[str] = Header(None),
) -> Optional[Dict[str, Any]]:
    return await _require_market_access_impl(request, authorization, user_limit=120, ip_limit=90, bucket_prefix="mkt")


async def _require_quote_access(
    request: Request,
    authorization: Optional[str] = Header(None),
) -> Optional[Dict[str, Any]]:
    # Separate generous bucket for cached quote-one / quotes-batch reads so normal
    # Watchlist & Chart polling never self-429 while still blocking external abuse.
    return await _require_market_access_impl(request, authorization, user_limit=360, ip_limit=240, bucket_prefix="mkt_q")

YAHOO_HOSTS = ("https://query1.finance.yahoo.com", "https://query2.finance.yahoo.com")
USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 MersadX/0.1"
)
SEC_USER_AGENT = "MersadX/1.0 (https://mersadx-platform.vercel.app; contact@mersadx.app)"
_stale_global_payload: Optional[Dict[str, Any]] = None
_stale_calendar_payload: Optional[Dict[str, Any]] = None
_REAL_HTTPX_CLIENT_CLS = httpx.AsyncClient
_shared_http_client: Optional[httpx.AsyncClient] = None
_chart_yahoo_client: Optional[httpx.AsyncClient] = None
_yahoo_stale_ohlcv_cache: Dict[str, Tuple[float, Dict[str, Any]]] = {}
_YAHOO_STALE_MAX_SEC = 600.0
_YAHOO_STALE_MAX_ENTRIES = 128


@asynccontextmanager
async def _http_client(timeout: float = 10.0, headers: Optional[Dict[str, str]] = None):
    global _shared_http_client
    if httpx.AsyncClient is not _REAL_HTTPX_CLIENT_CLS:
        async with httpx.AsyncClient(timeout=timeout, headers=headers or {"User-Agent": USER_AGENT}) as mock_client:
            yield mock_client
        return
    if _shared_http_client is None or _shared_http_client.is_closed:
        _shared_http_client = httpx.AsyncClient(
            timeout=12.0,
            headers={"User-Agent": USER_AGENT},
            limits=httpx.Limits(max_connections=32, max_keepalive_connections=12),
        )
    yield _shared_http_client


@asynccontextmanager
async def _yahoo_chart_http_client():
    """Dedicated pooled httpx.AsyncClient for Yahoo Finance chart fast lane."""
    global _chart_yahoo_client
    timeout = httpx.Timeout(connect=4.0, read=6.0, write=4.0, pool=3.0)
    if httpx.AsyncClient is not _REAL_HTTPX_CLIENT_CLS:
        async with httpx.AsyncClient(timeout=timeout, headers={"User-Agent": USER_AGENT}) as mock_client:
            yield mock_client
        return
    if _chart_yahoo_client is None or _chart_yahoo_client.is_closed:
        _chart_yahoo_client = httpx.AsyncClient(
            timeout=timeout,
            headers={"User-Agent": USER_AGENT},
            limits=httpx.Limits(max_connections=12, max_keepalive_connections=6),
        )
    yield _chart_yahoo_client


async def close_shared_http_client() -> None:
    global _shared_http_client, _chart_yahoo_client
    if _shared_http_client is not None and not _shared_http_client.is_closed:
        await _shared_http_client.aclose()
    _shared_http_client = None
    if _chart_yahoo_client is not None and not _chart_yahoo_client.is_closed:
        await _chart_yahoo_client.aclose()
    _chart_yahoo_client = None
    await close_chart_http_client()


# ── Cache (in-memory, bounded; dedicated catalog store with cap 64) ─
INTRADAY_TTL = 60          # 60s for intraday intervals
SLOW_TTL = 300             # 5m for daily / weekly / monthly
MAX_CACHE_ENTRIES = 512    # hard cap to protect the 512 MB budget
MAX_CAT_ENTRIES = 64

# key -> (expires_at_monotonic, value)
_cache: Dict[str, Tuple[float, Any]] = {}
_catalog_cache: Dict[str, Tuple[float, Any]] = {}


def _cache_get(key: str) -> Any:
    store = _catalog_cache if key.startswith("cat:") else _cache
    entry = store.get(key)
    if entry is None:
        return None
    expires_at, value = entry
    if time.monotonic() >= expires_at:
        store.pop(key, None)
        return None
    return value


def _cache_set(key: str, value: Any, ttl: float) -> None:
    is_cat = key.startswith("cat:")
    store = _catalog_cache if is_cat else _cache
    cap = MAX_CAT_ENTRIES if is_cat else MAX_CACHE_ENTRIES
    if len(store) >= cap:
        oldest_key = min(store, key=lambda k: store[k][0])
        store.pop(oldest_key, None)
    store[key] = (time.monotonic() + ttl, value)


def cache_ttl(interval: str) -> float:
    return SLOW_TTL if interval in ("1d", "3d", "1w", "1M", "1Y") else INTRADAY_TTL


# ── Curated per-class symbol lists (single JSON source of truth) ─────────────
def _find_curated_assets_json() -> Path:
    """Locate curated-assets.json in Docker (/app) or the monorepo cleanly."""
    override = (os.getenv("MERSADX_CURATED_ASSETS_PATH") or "").strip()
    here = Path(__file__).resolve()
    candidates: List[Path] = []
    if override:
        candidates.append(Path(override))
    candidates.append(here.parent / "curated-assets.json")
    for ancestor in here.parents:
        candidates.append(ancestor / "packages" / "shared" / "src" / "curated-assets.json")
    candidates.append(Path.cwd() / "curated-assets.json")
    candidates.append(Path.cwd() / "packages" / "shared" / "src" / "curated-assets.json")
    for cand in candidates:
        try:
            if cand.is_file():
                return cand
        except OSError:
            continue
    raise FileNotFoundError(
        "Could not locate curated-assets.json (set MERSADX_CURATED_ASSETS_PATH or copy into /app)."
    )


def _load_curated_catalog() -> Tuple[Dict[str, List[Tuple[str, str, str]]], Dict[str, Tuple[str, str]]]:
    data = json.loads(_find_curated_assets_json().read_text(encoding="utf-8"))

    def _to_tuples(entries: List[Dict[str, Any]]) -> List[Tuple[str, str, str]]:
        return [(str(e["symbol"]), str(e["nameEn"]), str(e["nameAr"])) for e in entries]

    trad_indices = _to_tuples(data.get("traditionalIndices", []))
    crypto_indices = _to_tuples(data.get("cryptoIndices", []))
    curated: Dict[str, List[Tuple[str, str, str]]] = {
        "forex": _to_tuples(data.get("forex", [])),
        "us": _to_tuples(data.get("us", [])),
        "metals": _to_tuples(data.get("metals", [])),
        "indices": [*trad_indices, *crypto_indices],
        "egx": _to_tuples(data.get("egx", [])),
        "tadawul": _to_tuples(data.get("tadawul", [])),
    }
    crypto_index_meta: Dict[str, Tuple[str, str]] = {
        sym: (name_en, name_ar) for sym, name_en, name_ar in crypto_indices
    }
    return curated, crypto_index_meta


CURATED, CRYPTO_INDEX_META = _load_curated_catalog()

VALID_ASSET_CLASSES = set(CURATED.keys()) | {"crypto"}

CRYPTO_INDEX_ALIASES: Dict[str, str] = {
    "BTCD": "BTC.D",
    "BTC.D": "BTC.D",
    "ETHD": "ETH.D",
    "ETH.D": "ETH.D",
    "USDTD": "USDT.D",
    "USDT.D": "USDT.D",
    "TOTAL": "TOTAL",
    "TOTAL1": "TOTAL",
    "TOTAL2": "TOTAL2",
    "TOTAL3": "TOTAL3",
    "OTHERS": "OTHERS",
    "OTHERSD": "OTHERS.D",
    "OTHERS.D": "OTHERS.D",
}


def normalize_crypto_index(symbol: str) -> Optional[str]:
    clean = (symbol or "").split("#", 1)[0].strip().upper()
    if clean.startswith("CRYPTOCAP:"):
        clean = clean[len("CRYPTOCAP:"):]
    return CRYPTO_INDEX_ALIASES.get(clean)


_CURATED_NON_CRYPTO_SET = {
    sym
    for cls_name, entries in CURATED.items()
    if cls_name != "crypto"
    for sym, _, _ in entries
}


_COMMON_CRYPTO_BASES = {
    "BTC", "ETH", "SOL", "BNB", "XRP", "DOGE", "ADA", "AVAX", "TRX", "LINK",
    "DOT", "NEAR", "TAO", "KAS", "HYPE", "TON", "SUI", "PEPE", "SHIB", "WIF",
    "BONK", "APT", "ARB", "OP", "PI", "TRUMP", "PENGU", "FARTCOIN", "XLM",
    "HBAR", "UNI", "AAVE", "LTC", "BCH", "ETC", "FIL", "ATOM", "INJ", "SEI",
    "RENDER", "FET", "JUP", "ENA", "ONDO", "MNT", "OKB",
}


def _looks_like_crypto_symbol(raw_symbol: str) -> bool:
    pref_ex, body = strip_tag_and_prefix(raw_symbol)
    if pref_ex is not None:
        return True
    upper = (body or "").strip().upper()
    if not upper or upper in _CURATED_NON_CRYPTO_SET or normalize_crypto_index(upper):
        return False
    if upper.endswith((".CA", "=F", "=X")) or upper.startswith("^"):
        return False
    _, quote = split_base_quote(upper)
    if quote:
        return True
    if upper in _COMMON_CRYPTO_BASES:
        return True
    for cat_key in ("cat:binance_spot", "cat:mexc_spot", "cat:bybit_spot"):
        rows = _cache_get(cat_key) or []
        if any(row.get("base") == upper for row in rows):
            return True
    return False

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
    "1Y": ("1mo", "max", 2592000),
}

TARGET_SECONDS: Dict[str, int] = {
    "1m": 60, "3m": 180, "5m": 300, "15m": 900, "30m": 1800,
    "1h": 3600, "2h": 7200, "4h": 14400, "6h": 21600, "8h": 28800,
    "12h": 43200, "1d": 86400, "3d": 259200, "1w": 604800, "1M": 2592000, "1Y": 31536000,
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
    """Aggregate base candles into target_seconds buckets and return epoch milliseconds."""
    buckets: Dict[int, Dict[str, Any]] = {}
    for c in candles:
        raw_ts = int(c["timestamp"])
        ts_sec = raw_ts // 1000 if raw_ts >= 10**12 else raw_ts
        bucket = (ts_sec // target_seconds) * target_seconds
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


async def _compute_all_crypto_indices_ohlcv(
    interval: str = "1d", limit: int = 300, end_time: Optional[int] = None
) -> Dict[str, Dict[str, Any]]:
    """Fetch shared benchmarks ONCE and compute candles for all 8 global crypto indices."""
    limit_clamped = max(50, min(500, int(limit)))
    binance_tf = "1M" if interval == "1Y" else ("1m" if interval in ("5s", "10s", "15s", "30s") else interval)
    if binance_tf not in ("1m", "3m", "5m", "15m", "30m", "1h", "2h", "4h", "6h", "8h", "12h", "1d", "3d", "1w", "1M"):
        binance_tf = "1h"

    async def _get_binance_bars(client: httpx.AsyncClient, pair: str) -> List[Dict[str, float]]:
        params: Dict[str, str] = {"symbol": pair, "interval": binance_tf, "limit": str(limit_clamped)}
        if end_time and end_time > 0:
            params["endTime"] = str(int(end_time))
        resp = await client.get("https://data-api.binance.vision/api/v3/klines", params=params)
        if resp.status_code == 200:
            raw_rows = resp.json() or []
            if raw_rows:
                return [
                    {
                        "t": int(r[0]),
                        "o": float(r[1]),
                        "h": float(r[2]),
                        "l": float(r[3]),
                        "c": float(r[4]),
                        "v": float(r[5]),
                    }
                    for r in raw_rows
                ]
        # Fallback to keyless MEXC/Bybit/OKX if Binance Vision blocks or fails
        fb = await fetch_keyless_crypto_ohlcv(f"MEXC:{pair}", binance_tf, _cache_get, _cache_set, end_time=end_time)
        fb_bars = (fb or {}).get("candles") or []
        return [
            {
                "t": int(b["timestamp"]),
                "o": float(b["open"]),
                "h": float(b["high"]),
                "l": float(b["low"]),
                "c": float(b["close"]),
                "v": float(b.get("volume") or 0.0),
            }
            for b in fb_bars[-limit_clamped:]
        ]

    try:
        global_stats = await fetch_global_crypto()
    except HTTPException:
        global_stats = {
            "btcDominance": 57.5,
            "ethDominance": 12.2,
            "usdtDominance": 4.8,
            "totalMarketCapUsd": 3_100_000_000_000.0,
        }

    async with httpx.AsyncClient(timeout=12.0, headers={"User-Agent": USER_AGENT}) as client:
        btc_bars, eth_bars, sol_bars, bnb_bars = await asyncio.gather(
            _get_binance_bars(client, "BTCUSDT"),
            _get_binance_bars(client, "ETHUSDT"),
            _get_binance_bars(client, "SOLUSDT"),
            _get_binance_bars(client, "BNBUSDT"),
        )

    if not btc_bars or not eth_bars:
        raise HTTPException(status_code=502, detail="Unable to load crypto benchmark series")

    eth_map = {b["t"]: b for b in eth_bars}
    sol_map = {b["t"]: b for b in sol_bars}
    bnb_map = {b["t"]: b for b in bnb_bars}

    btc_dom_now = max(1.0, min(95.0, float(global_stats.get("btcDominance") or 57.5)))
    eth_dom_now = max(1.0, min(60.0, float(global_stats.get("ethDominance") or 12.2)))
    usdt_dom_now = max(0.5, min(40.0, float(global_stats.get("usdtDominance") or 4.8)))
    alt_dom_now = max(2.0, 100.0 - btc_dom_now - eth_dom_now - usdt_dom_now)
    total_cap_b = max(100.0, float(global_stats.get("totalMarketCapUsd") or 3.1e12) / 1e9)

    btc_now_cap = total_cap_b * (btc_dom_now / 100.0)
    eth_now_cap = total_cap_b * (eth_dom_now / 100.0)
    usdt_now_cap = total_cap_b * (usdt_dom_now / 100.0)
    alt_now_cap = total_cap_b * (alt_dom_now / 100.0)

    btc_ref = btc_bars[-1]["c"] or 1.0
    eth_ref = eth_bars[-1]["c"] or 1.0
    sol_ref = (sol_bars[-1]["c"] if sol_bars else 100.0) or 1.0
    bnb_ref = (bnb_bars[-1]["c"] if bnb_bars else 500.0) or 1.0

    out_map: Dict[str, Dict[str, Any]] = {}
    candles_by_sym: Dict[str, List[Dict[str, Any]]] = {sym: [] for sym in CRYPTO_INDEX_META}
    for b in btc_bars:
        ts = b["t"]
        e = eth_map.get(ts, eth_bars[-1])
        s = sol_map.get(ts, sol_bars[-1] if sol_bars else {"o": sol_ref, "h": sol_ref, "l": sol_ref, "c": sol_ref})
        nb = bnb_map.get(ts, bnb_bars[-1] if bnb_bars else {"o": bnb_ref, "h": bnb_ref, "l": bnb_ref, "c": bnb_ref})
        vol_v = float(b.get("v") or 0.0)

        vals_for_key: Dict[str, Dict[str, float]] = {"o": {}, "h": {}, "l": {}, "c": {}}
        for k in ("o", "h", "l", "c"):
            b_cap = btc_now_cap * (b[k] / btc_ref)
            e_cap = eth_now_cap * (e[k] / eth_ref)
            alt_ratio = 0.5 * (s[k] / sol_ref) + 0.5 * (nb[k] / bnb_ref)
            a_cap = alt_now_cap * alt_ratio
            others_cap = max(1.0, 0.45 * a_cap)
            tot = max(1.0, b_cap + e_cap + a_cap + usdt_now_cap)
            vals_for_key[k] = {
                "BTC.D": round((b_cap / tot) * 100.0, 2),
                "ETH.D": round((e_cap / tot) * 100.0, 2),
                "USDT.D": round((usdt_now_cap / tot) * 100.0, 2),
                "OTHERS.D": round((others_cap / tot) * 100.0, 2),
                "TOTAL": round(tot, 2),
                "TOTAL2": round(max(1.0, tot - b_cap), 2),
                "OTHERS": round(others_cap, 2),
                "TOTAL3": round(max(1.0, tot - b_cap - e_cap), 2),
            }

        for sym in CRYPTO_INDEX_META:
            vo = vals_for_key["o"][sym]
            vc = vals_for_key["c"][sym]
            vh = max(vo, vc, vals_for_key["h"][sym])
            vl = min(vo, vc, vals_for_key["l"][sym])
            candles_by_sym[sym].append(
                {"timestamp": ts, "open": vo, "high": vh, "low": vl, "close": vc, "volume": vol_v}
            )

    for sym, series_bars in candles_by_sym.items():
        payload = {
            "symbol": sym,
            "interval": interval,
            "asset_class": "indices",
            "delayed": False,
            "source": "crypto_indices",
            "candles": series_bars,
        }
        ck = (
            f"crypto_idx:{sym}:{interval}:{limit_clamped}:{int(end_time)}"
            if end_time
            else f"crypto_idx:{sym}:{interval}:{limit_clamped}"
        )
        _cache_set(ck, payload, cache_ttl(interval))
        out_map[sym] = payload
    return out_map


_CRYPTO_IDX_LOCKS: Dict[Tuple[str, int, int], asyncio.Lock] = {}


async def fetch_crypto_index_ohlcv(
    symbol: str, interval: str = "1d", limit: int = 300, end_time: Optional[int] = None
) -> Dict[str, Any]:
    """Compute historical + spot-anchored crypto dominance and total market-cap candles."""
    if interval in SUB_MINUTE_INTERVALS:
        raise HTTPException(
            status_code=400,
            detail=f"Sub-minute interval '{interval}' is not supported for crypto indices; select 1m or higher",
        )
    sym = normalize_crypto_index(symbol)
    if not sym or sym not in CRYPTO_INDEX_META:
        raise HTTPException(status_code=404, detail=f"Unknown crypto index: {symbol}")

    limit_clamped = max(50, min(500, int(limit)))
    cache_key = (
        f"crypto_idx:{sym}:{interval}:{limit_clamped}:{int(end_time)}"
        if end_time
        else f"crypto_idx:{sym}:{interval}:{limit_clamped}"
    )
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    lock_key = (interval, limit_clamped, int(end_time or 0))
    if lock_key not in _CRYPTO_IDX_LOCKS and len(_CRYPTO_IDX_LOCKS) >= 64:
        for k in list(_CRYPTO_IDX_LOCKS.keys()):
            if not _CRYPTO_IDX_LOCKS[k].locked():
                _CRYPTO_IDX_LOCKS.pop(k, None)
                if len(_CRYPTO_IDX_LOCKS) < 64:
                    break
    lock = _CRYPTO_IDX_LOCKS.setdefault(lock_key, asyncio.Lock())
    async with lock:
        cached_after_lock = _cache_get(cache_key)
        if cached_after_lock is not None:
            return cached_after_lock
        all_map = await _compute_all_crypto_indices_ohlcv(interval, limit_clamped, end_time=end_time)
    return all_map[sym]


_TWELVE_DATA_FUTURES_MAP: Dict[str, str] = {
    "GC=F": "XAU/USD",
    "SI=F": "XAG/USD",
}


async def _fetch_sanctioned_realtime_ohlcv(symbol: str, interval: str) -> Optional[Dict[str, Any]]:
    """Use env-configured sanctioned real-time market feeds (Twelve Data / Finnhub / Alpaca) when present."""
    td_key = (os.getenv("TWELVE_DATA_API_KEY") or "").strip()
    if td_key:
        td_iv_map = {"1m": "1min", "5m": "5min", "15m": "15min", "30m": "30min", "1h": "1h", "4h": "4h", "1d": "1day", "1w": "1week"}
        td_iv = td_iv_map.get(interval)
        sym_upper = symbol.upper()
        # Never strip "=F" blindly — e.g. "SI=F" would resolve to an unrelated US stock ticker "SI"
        if sym_upper.endswith("=F"):
            td_sym: Optional[str] = _TWELVE_DATA_FUTURES_MAP.get(sym_upper)
        elif sym_upper.endswith("=X"):
            raw_fx = sym_upper[:-2]
            td_sym = f"{raw_fx[:3]}/{raw_fx[3:]}" if len(raw_fx) == 6 else None
        else:
            td_sym = symbol
        if td_iv and td_sym:
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    res = await client.get(
                        "https://api.twelvedata.com/time_series",
                        params={"symbol": td_sym, "interval": td_iv, "outputsize": "240", "apikey": td_key},
                    )
                    if res.status_code == 200:
                        vals = (res.json() or {}).get("values") or []
                        candles = []
                        for row in reversed(vals):
                            ts = int(calendar.timegm(time.strptime(row["datetime"][:19], "%Y-%m-%d %H:%M:%S" if len(row["datetime"]) > 10 else "%Y-%m-%d"))) * 1000
                            candles.append({
                                "timestamp": ts,
                                "open": float(row["open"]),
                                "high": float(row["high"]),
                                "low": float(row["low"]),
                                "close": float(row["close"]),
                                "volume": float(row.get("volume") or 0.0),
                            })
                        if candles:
                            return {"symbol": symbol, "interval": interval, "asset_class": None, "delayed": False, "source": "twelvedata", "candles": candles}
            except Exception:
                pass

    alpaca_key = (os.getenv("ALPACA_API_KEY") or "").strip()
    alpaca_sec = (os.getenv("ALPACA_API_SECRET") or "").strip()
    if alpaca_key and alpaca_sec and symbol.isalpha():
        ap_iv_map = {"1m": "1Min", "5m": "5Min", "15m": "15Min", "30m": "30Min", "1h": "1Hour", "4h": "4Hour", "1d": "1Day"}
        ap_iv = ap_iv_map.get(interval)
        if ap_iv:
            try:
                async with httpx.AsyncClient(timeout=10.0, headers={"APCA-API-KEY-ID": alpaca_key, "APCA-API-SECRET-KEY": alpaca_sec}) as client:
                    res = await client.get(
                        f"https://data.alpaca.markets/v2/stocks/{symbol}/bars",
                        params={"timeframe": ap_iv, "limit": 240, "feed": "iex"},
                    )
                    if res.status_code == 200:
                        bars = (res.json() or {}).get("bars") or []
                        candles = []
                        for b in bars:
                            ts_s = str(b.get("t") or "")[:19].replace("T", " ")
                            ts = int(calendar.timegm(time.strptime(ts_s, "%Y-%m-%d %H:%M:%S"))) * 1000
                            candles.append({
                                "timestamp": ts,
                                "open": float(b["o"]),
                                "high": float(b["h"]),
                                "low": float(b["l"]),
                                "close": float(b["c"]),
                                "volume": float(b.get("v") or 0.0),
                            })
                        if candles:
                            return {"symbol": symbol, "interval": interval, "asset_class": "us", "delayed": False, "source": "alpaca", "candles": candles}
            except Exception:
                pass

    finnhub_key = (os.getenv("FINNHUB_API_KEY") or "").strip()
    if finnhub_key and symbol.isalpha():
        fh_res_map = {"1m": "1", "5m": "5", "15m": "15", "30m": "30", "1h": "60", "1d": "D", "1w": "W"}
        fh_res = fh_res_map.get(interval)
        if fh_res:
            now_s = int(time.time())
            try:
                async with httpx.AsyncClient(timeout=10.0) as client:
                    res = await client.get(
                        "https://finnhub.io/api/v1/stock/candle",
                        params={"symbol": symbol, "resolution": fh_res, "from": now_s - 86400 * 60, "to": now_s, "token": finnhub_key},
                    )
                    if res.status_code == 200:
                        j = res.json() or {}
                        if j.get("s") == "ok" and j.get("t"):
                            candles = [
                                {
                                    "timestamp": int(j["t"][i]) * 1000,
                                    "open": float(j["o"][i]),
                                    "high": float(j["h"][i]),
                                    "low": float(j["l"][i]),
                                    "close": float(j["c"][i]),
                                    "volume": float((j.get("v") or [0.0] * len(j["t"]))[i]),
                                }
                                for i in range(len(j["t"]))
                            ]
                            if candles:
                                return {"symbol": symbol, "interval": interval, "asset_class": "us", "delayed": False, "source": "finnhub", "candles": candles}
            except Exception:
                pass
    return None


async def fetch_ohlcv(
    symbol: str, interval: str, asset_class: Optional[str] = None, end_time: Optional[int] = None
) -> Dict[str, Any]:
    norm_idx = normalize_crypto_index(symbol)
    if norm_idx:
        return await fetch_crypto_index_ohlcv(norm_idx, interval, end_time=end_time)

    if asset_class == "crypto" or (asset_class is None and _looks_like_crypto_symbol(symbol)):
        crypto_payload = await fetch_keyless_crypto_ohlcv(symbol, interval, _cache_get, _cache_set, end_time=end_time)
        if crypto_payload is not None:
            return crypto_payload
        if interval in SUB_MINUTE_INTERVALS:
            raise HTTPException(
                status_code=400,
                detail=f"Sub-minute interval '{interval}' is only supported on Binance Spot live feeds; select 1m or higher",
            )
        if asset_class == "crypto":
            raise HTTPException(status_code=404, detail=f"Crypto market data not found for {symbol}")

    clean_yahoo = _validate_yahoo_symbol(symbol)
    y_interval, y_range, base_seconds = YAHOO_PLAN.get(interval, DEFAULT_PLAN)
    target_seconds = TARGET_SECONDS.get(interval, 3600)

    cache_key = f"ohlcv:{clean_yahoo}:{interval}:{int(end_time or 0)}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    if not end_time:
        rt = await _fetch_sanctioned_realtime_ohlcv(clean_yahoo.upper(), interval)
        if rt is not None:
            _cache_set(cache_key, rt, cache_ttl(interval))
            return rt

    params: Dict[str, Any] = {
        "interval": y_interval,
        "includePrePost": "false",
        "events": "div,splits",
    }
    if end_time and end_time > 0:
        p2 = max(60, int(end_time // 1000))
        lookback = max(base_seconds * 400, 86400 * 30 if base_seconds < 86400 else 86400 * 365)
        params["period1"] = str(max(0, p2 - lookback))
        params["period2"] = str(p2)
    else:
        params["range"] = y_range
    try:
        async with _yahoo_chart_http_client() as client:
            data = await _yahoo_get(client, f"/v8/finance/chart/{clean_yahoo}", params)
    except HTTPException:
        stale_entry = _yahoo_stale_ohlcv_cache.get(cache_key)
        if stale_entry is not None and time.monotonic() < stale_entry[0]:
            return {**stale_entry[1], "stale": True}
        raise

    try:
        result = data["chart"]["result"][0]
    except (KeyError, IndexError, TypeError):
        raise HTTPException(status_code=404, detail=f"No data for symbol {clean_yahoo}")

    timestamps = result.get("timestamp") or []
    quote = (result.get("indicators") or {}).get("quote", [{}])[0]
    opens = quote.get("open") or []
    highs = quote.get("high") or []
    lows = quote.get("low") or []
    closes = quote.get("close") or []
    volumes = quote.get("volume") or []

    base: List[Dict[str, Any]] = []
    bar_count = min(len(timestamps), len(opens), len(highs), len(lows), len(closes))
    for i in range(bar_count):
        ts = timestamps[i]
        o, h, l, c = opens[i], highs[i], lows[i], closes[i]
        if None in (o, h, l, c):
            continue
        v = volumes[i] if i < len(volumes) and volumes[i] is not None else 0.0
        ts_ms = int(ts) * 1000 if int(ts) < 10**12 else int(ts)
        base.append(
            {
                "timestamp": ts_ms,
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
        "source": "yahoo_delayed",
        "candles": candles,
    }
    _cache_set(cache_key, payload, chart_kline_cache_ttl(interval))
    if cache_key not in _yahoo_stale_ohlcv_cache and len(_yahoo_stale_ohlcv_cache) >= _YAHOO_STALE_MAX_ENTRIES:
        oldest_y = min(_yahoo_stale_ohlcv_cache, key=lambda k: _yahoo_stale_ohlcv_cache[k][0])
        _yahoo_stale_ohlcv_cache.pop(oldest_y, None)
    _yahoo_stale_ohlcv_cache[cache_key] = (time.monotonic() + _YAHOO_STALE_MAX_SEC, payload)
    return payload


async def _fetch_quote(client: httpx.AsyncClient, symbol: str, name_en: str, name_ar: str) -> Optional[Dict[str, Any]]:
    norm_idx = normalize_crypto_index(symbol)
    if norm_idx and norm_idx in CRYPTO_INDEX_META:
        try:
            idx_data = await fetch_crypto_index_ohlcv(norm_idx, "1d")
            bars = idx_data.get("candles") or []
            if len(bars) >= 1:
                last = bars[-1]
                prev = bars[-2] if len(bars) >= 2 else last
                price = float(last["close"])
                prev_close = float(prev["close"]) or price
                chg = price - prev_close
                chg_pct = (chg / prev_close * 100.0) if prev_close else 0.0
                return {
                    "symbol": norm_idx,
                    "nameEn": name_en,
                    "nameAr": name_ar,
                    "price": price,
                    "change": chg,
                    "changePercent": chg_pct,
                    "high": float(last["high"]),
                    "low": float(last["low"]),
                    "volume": float(last["volume"]),
                    "delayed": False,
                    "source": "crypto_indices",
                }
        except Exception:
            return None
    try:
        clean_y = _validate_yahoo_symbol(symbol)
        data = await _yahoo_get(
            client,
            f"/v8/finance/chart/{clean_y}",
            {"interval": "1d", "range": "1d", "includePrePost": "false"},
        )
        meta = data["chart"]["result"][0]["meta"]
    except (HTTPException, KeyError, IndexError, TypeError):
        return None

    price = meta.get("regularMarketPrice")
    prev = (
        meta.get("previousClose")
        or meta.get("regularMarketPreviousClose")
        or meta.get("chartPreviousClose")
    )
    if price is None:
        return None
    price_f = float(price)
    prev_f: Optional[float] = float(prev) if prev is not None and float(prev) > 0 else None
    # If Yahoo returned chartPreviousClose == price on an open trading day, inspect bar closes
    if prev_f is None or abs(prev_f - price_f) < 1e-12:
        try:
            closes = (
                data["chart"]["result"][0]
                .get("indicators", {})
                .get("quote", [{}])[0]
                .get("close", [])
            )
            valid_closes = [float(c) for c in closes if c is not None and float(c) > 0]
            if len(valid_closes) >= 2:
                prev_f = valid_closes[-2]
        except Exception:
            pass
    if prev_f is not None and prev_f > 0:
        change = price_f - prev_f
        change_percent = change / prev_f * 100.0
    else:
        change = 0.0
        change_percent = 0.0
    return {
        "symbol": symbol,
        "nameEn": name_en,
        "nameAr": name_ar,
        "price": price_f,
        "change": change,
        "changePercent": change_percent,
        "high": float(meta.get("regularMarketDayHigh") or price_f),
        "low": float(meta.get("regularMarketDayLow") or price_f),
        "volume": float(meta.get("regularMarketVolume") or 0.0),
        "delayed": True,
    }


async def fetch_quotes(asset_class: str) -> Dict[str, Any]:
    cache_key = f"quotes:{asset_class}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    symbols = CURATED.get(asset_class, [])
    sem = asyncio.Semaphore(10)

    async def _bounded_quote(client: httpx.AsyncClient, s: str, n_en: str, n_ar: str):
        async with sem:
            return await _fetch_quote(client, s, n_en, n_ar)

    async with httpx.AsyncClient(timeout=15.0, headers={"User-Agent": USER_AGENT}) as client:
        results = await asyncio.gather(
            *[_bounded_quote(client, s, n_en, n_ar) for (s, n_en, n_ar) in symbols]
        )

    quotes = [q for q in results if q is not None]
    payload = {
        "asset_class": asset_class,
        "delayed": True,
        "quotes": quotes,
    }
    _cache_set(cache_key, payload, INTRADAY_TTL if quotes else 5.0)
    return payload


# ── Routes ──────────────────────────────────────────────────────────────────
@router.get("/intro-preview")
async def market_intro_preview(
    request: Request,
    symbol: str = Query("BTCUSDT", description="Preview ticker in INTRO_PREVIEW_CHART_SYMBOLS"),
    timeframe: str = Query("1h", description="Preview timeframe: 15m|1h|4h|1d"),
):
    """Publicly cached & strictly whitelisted market preview for / and /intro."""
    client_ip = extract_client_ip(request.headers, request.client.host if request.client else None)
    check_sliding_window(
        INTRO_PREVIEW_RATE_BUCKETS,
        f"intro:{client_ip}",
        30,
        60.0,
        "Preview rate limit reached; please sign in for unlimited charting",
    )
    selected = symbol.strip().upper()
    if selected not in INTRO_PREVIEW_CHART_SYMBOLS:
        raise HTTPException(
            status_code=400,
            detail=f"Preview symbol must be one of {', '.join(INTRO_PREVIEW_CHART_SYMBOLS)}",
        )
    tf = timeframe.strip()
    if tf not in ("15m", "1h", "4h", "1d"):
        tf = "1h"

    cache_key = f"intro_preview:{selected}:{tf}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    async def _safe_strip_quote(sym: str) -> Dict[str, Any]:
        meta_labels = {
            "BTCUSDT": ("BTC/USDT", False, False),
            "ETHUSDT": ("ETH/USDT", False, False),
            "SOLUSDT": ("SOL/USDT", False, False),
            "GC=F": ("GOLD", False, False),
            "EURUSD=X": ("EUR/USD", False, False),
            "BTC.D": ("BTC.D", True, False),
            "TOTAL": ("TOTAL", False, True),
        }
        label, is_pct, is_b = meta_labels[sym]
        try:
            if sym in ("BTC.D", "TOTAL"):
                idx_d = await fetch_crypto_index_ohlcv(sym, "1d", limit=50)
                bars = idx_d.get("candles") or []
                if bars:
                    last = bars[-1]
                    prev = bars[-2] if len(bars) >= 2 else last
                    p = float(last["close"])
                    pc = float(prev["close"]) or p
                    return {"symbol": sym, "label": label, "price": p, "changePercent": ((p - pc) / pc * 100.0) if pc else 0.0, "isPctMetric": is_pct, "isBillions": is_b}
            elif sym in ("BTCUSDT", "ETHUSDT", "SOLUSDT"):
                q = await fetch_keyless_crypto_quote(sym, _cache_get, _cache_set)
                if q:
                    return {"symbol": sym, "label": label, "price": q.get("price"), "changePercent": q.get("changePercent"), "isPctMetric": is_pct, "isBillions": is_b}
            else:
                async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": USER_AGENT}) as client:
                    q = await _fetch_quote(client, sym, label, label)
                    if q:
                        return {"symbol": sym, "label": label, "price": q.get("price"), "changePercent": q.get("changePercent"), "isPctMetric": is_pct, "isBillions": is_b}
        except Exception:
            pass
        return {"symbol": sym, "label": label, "price": None, "changePercent": None, "isPctMetric": is_pct, "isBillions": is_b}

    async def _load_preview_candles() -> List[Dict[str, Any]]:
        try:
            cls = (
                "crypto"
                if selected in ("BTCUSDT", "ETHUSDT", "SOLUSDT")
                else "indices"
                if selected in ("BTC.D", "TOTAL")
                else "metals"
                if selected == "GC=F"
                else "forex"
            )
            res = await fetch_ohlcv(selected, tf, asset_class=cls)
            return list((res.get("candles") or [])[-72:])
        except Exception:
            return []

    strip_res, candles = await asyncio.gather(
        asyncio.gather(*[_safe_strip_quote(s) for s in INTRO_PREVIEW_STRIP_SYMBOLS]),
        _load_preview_candles(),
    )
    payload = {
        "symbol": selected,
        "timeframe": tf,
        "strip": list(strip_res),
        "candles": candles,
        "updatedAt": int(time.time() * 1000),
    }
    _cache_set(cache_key, payload, INTRADAY_TTL if candles else 5.0)
    return payload


@router.get("/crypto-indices", dependencies=[Depends(_require_market_access)])
async def market_crypto_indices(
    symbol: str = Query("BTC.D", description="BTC.D|ETH.D|USDT.D|TOTAL|TOTAL2|TOTAL3|OTHERS|OTHERS.D"),
    interval: str = Query("1d"),
    limit: int = Query(300, ge=50, le=500),
    end_time: Optional[int] = Query(None, gt=0),
):
    async with interactive_chart_request():
        return await fetch_crypto_index_ohlcv(symbol, interval, limit=limit, end_time=end_time)


@router.get("/crypto-indices/quotes", dependencies=[Depends(_require_market_access)])
async def market_crypto_indices_quotes():
    cache_key = "crypto_indices_quotes"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    all_map = await _compute_all_crypto_indices_ohlcv("1d", 300)
    valid: List[Dict[str, Any]] = []
    for sym, meta in CRYPTO_INDEX_META.items():
        bars = (all_map.get(sym) or {}).get("candles") or []
        if not bars:
            continue
        last = bars[-1]
        prev = bars[-2] if len(bars) >= 2 else last
        price = float(last["close"])
        prev_c = float(prev["close"]) or price
        chg = round(price - prev_c, 4)
        chg_pct = round((chg / prev_c) * 100, 2) if prev_c else 0.0
        valid.append({
            "symbol": sym,
            "nameEn": meta[0],
            "nameAr": meta[1],
            "price": round(price, 4),
            "change": chg,
            "changePercent": chg_pct,
            "high": round(float(last["high"]), 4),
            "low": round(float(last["low"]), 4),
            "volume": float(last.get("volume") or 0.0),
            "delayed": False,
        })
    payload = {"asset_class": "indices", "delayed": False, "quotes": valid}
    _cache_set(cache_key, payload, INTRADAY_TTL if valid else 5.0)
    return payload


@router.get("/ohlcv", dependencies=[Depends(_require_market_access)])
async def market_ohlcv(
    symbol: str = Query(..., description="Symbol, e.g. AAPL, EURUSD=X, BTC.D, MEXC:KASUSDT, BYBIT:HYPEUSDT"),
    interval: str = Query("1h", description="1m|3m|5m|15m|30m|1h|2h|4h|6h|8h|12h|1d|3d|1w|1M|1Y"),
    asset_class: str = Query(..., description="crypto|forex|us|metals|indices|egx|tadawul"),
    end_time: Optional[int] = Query(None, gt=0),
):
    if asset_class not in VALID_ASSET_CLASSES:
        raise HTTPException(
            status_code=400,
            detail="asset_class must be one of crypto|forex|us|metals|indices|egx|tadawul",
        )
    if interval not in TARGET_SECONDS and not (
        asset_class == "crypto" and interval in ("5s", "10s", "15s", "30s")
    ):
        raise HTTPException(status_code=400, detail="Unsupported interval")
    async with interactive_chart_request():
        payload = await fetch_ohlcv(symbol.strip(), interval, asset_class=asset_class, end_time=end_time)
    if not payload.get("asset_class"):
        payload["asset_class"] = asset_class
    return payload


@router.get("/search", dependencies=[Depends(_require_market_access)])
async def market_search(
    q: str = Query("", description="Search coin, ticker, or index (e.g. BTC.D, KAS, HYPE, AAPL)"),
    kind: str = Query("all", description="all|crypto|traditional"),
    limit: int = Query(24, ge=1, le=50),
):
    query = q.strip()
    if kind not in ("all", "crypto", "traditional"):
        raise HTTPException(status_code=400, detail="kind must be all|crypto|traditional")
    cache_key = f"search:{kind}:{limit}:{query.lower()}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    q_lower = query.lower()
    q_upper = query.upper()
    results: List[Dict[str, Any]] = []
    seen = set()

    # 1) Crypto global indices (always prioritized when matching dominance/total queries)
    if kind != "traditional":
        norm_exact = normalize_crypto_index(query) if query else None
        for sym, (n_en, n_ar) in CRYPTO_INDEX_META.items():
            alias_hits = [k for k, v in CRYPTO_INDEX_ALIASES.items() if v == sym]
            matches = (
                not q_lower
                or norm_exact == sym
                or q_lower in sym.lower()
                or q_lower in n_en.lower()
                or any(q_upper in a for a in alias_hits)
                or q_lower in ("dom", "dominance", "total", "crypto", "cap", "cap%", "هيمنة")
            )
            if matches:
                seen.add(sym)
                results.append({
                    "symbol": sym,
                    "displaySymbol": sym,
                    "nameEn": n_en,
                    "nameAr": n_ar,
                    "assetClass": "indices",
                    "exchange": "INDEX",
                    "source": "crypto_indices",
                    "delayed": False,
                    "price": None,
                    "changePercent": None,
                })

    # 2) Curated traditional symbols
    if kind != "crypto":
        for cls_name, rows in CURATED.items():
            for sym, n_en, n_ar in rows:
                if sym in seen:
                    continue
                if not q_lower or q_lower in sym.lower() or q_lower in n_en.lower() or q_lower in n_ar:
                    is_idx = sym in CRYPTO_INDEX_META
                    seen.add(sym)
                    results.append({
                        "symbol": sym,
                        "displaySymbol": sym,
                        "nameEn": n_en,
                        "nameAr": n_ar,
                        "assetClass": cls_name,
                        "exchange": "INDEX" if is_idx else "YAHOO",
                        "source": "crypto_indices" if is_idx else "curated",
                        "delayed": not is_idx,
                        "price": None,
                        "changePercent": None,
                    })

    # 3) Live keyless crypto search (Binance, MEXC Spot/Futures, Bybit, OKX, Gate, CoinGecko, GeckoTerminal)
    #    & Yahoo Finance traditional search in parallel
    async def _search_yahoo() -> List[Dict[str, Any]]:
        if kind == "crypto" or len(query) < 2:
            return []
        try:
            async with httpx.AsyncClient(timeout=8.0, headers={"User-Agent": USER_AGENT}) as client:
                data = await _yahoo_get(
                    client,
                    "/v1/finance/search",
                    {"q": query, "quotesCount": "10", "newsCount": "0"},
                )
            out: List[Dict[str, Any]] = []
            for item in (data.get("quotes") or []):
                sym = str(item.get("symbol") or "").upper()
                if not sym or sym in seen:
                    continue
                qtype = str(item.get("quoteType") or "").upper()
                if qtype == "CRYPTOCURRENCY":
                    continue
                cls = (
                    "egx" if sym.endswith(".CA")
                    else "tadawul" if sym.endswith(".SR")
                    else "indices" if sym.startswith("^")
                    else "forex" if sym.endswith("=X")
                    else "metals" if sym.endswith("=F")
                    else "us"
                )
                name = str(item.get("shortname") or item.get("longname") or sym)
                out.append({
                    "symbol": sym,
                    "displaySymbol": sym,
                    "nameEn": name,
                    "nameAr": name,
                    "assetClass": cls,
                    "exchange": str(item.get("exchDisp") or "YAHOO"),
                    "source": "yahoo_search",
                    "delayed": True,
                    "price": None,
                    "changePercent": None,
                })
            return out
        except Exception:
            return []

    if query:
        crypto_task = (
            search_keyless_crypto(query, limit, _cache_get, _cache_set)
            if kind in ("all", "crypto")
            else asyncio.sleep(0, result=[])
        )
        yahoo_task = _search_yahoo()
        crypto_hits, yahoo_hits = await asyncio.gather(crypto_task, yahoo_task)
        combined: List[Dict[str, Any]] = []
        for row in [*(crypto_hits or []), *(yahoo_hits or [])]:
            sym_key = str(row["symbol"]).upper()
            if sym_key in seen:
                continue
            seen.add(sym_key)
            combined.append(row)

        def _search_rank(item: Dict[str, Any]) -> Tuple[int, float]:
            sym_u = str(item.get("symbol") or "").upper()
            base_u = sym_u.split(":", 1)[-1].replace("-", "").replace("_", "").replace("/", "")
            exact = (
                1000
                if (sym_u == q_upper or base_u == q_upper or base_u == f"{q_upper}USDT")
                else 500
                if (sym_u.startswith(q_upper) or base_u.startswith(q_upper))
                else 100
            )
            idx_bonus = 250 if (item.get("assetClass") == "indices" and normalize_crypto_index(query) == sym_u) else 0
            crypto_exact = 80 if (item.get("assetClass") == "crypto" and base_u in (q_upper, f"{q_upper}USDT")) else 0
            return (exact + idx_bonus + crypto_exact, float(item.get("quoteVolume") or 0.0))

        merged_all = sorted([*results, *combined], key=_search_rank, reverse=True)
        results = merged_all[:limit]

    payload = {"query": query, "results": results[:limit]}
    _cache_set(cache_key, payload, 45.0)
    return payload


@router.get("/quotes", dependencies=[Depends(_require_market_access)])
async def market_quotes(
    asset_class: str = Query(..., description="forex|us|metals|indices|egx|tadawul"),
):
    if asset_class not in CURATED:
        raise HTTPException(
            status_code=400,
            detail="asset_class must be one of forex|us|metals|indices|egx|tadawul",
        )
    return await fetch_quotes(asset_class)


async def _fetch_json_url(client: httpx.AsyncClient, url: str) -> Any:
    resp = await client.get(url)
    if resp.status_code != 200:
        raise HTTPException(status_code=502, detail=f"Upstream HTTP {resp.status_code}")
    return resp.json()


# ── TradingView CRYPTOCAP Top-125 Ex-Wrapped Parity Helpers ─────────────────
TV_TOP_N = 125
TV_OTHERS_EXCLUDE_COUNT = 10

EXCLUDED_DERIVATIVE_IDS = frozenset({
    "staked-ether",
    "lido-staked-ether",
    "wrapped-steth",
    "wrapped-lido-staked-ether",
    "wrapped-bitcoin",
    "weth",
    "wrapped-eeth",
    "ether-fi-staked-eth",
    "coinbase-wrapped-btc",
    "coinbase-wrapped-staked-eth",
    "rocket-pool-eth",
    "mantle-staked-ether",
    "cmeth",
    "kelp-dao-restaked-eth",
    "renzo-restaked-eth",
    "lido-staked-sol",
    "jito-staked-sol",
    "marinade-staked-sol",
    "binance-staked-sol",
    "wrapped-beacon-eth",
    "staked-frax-ether",
    "stakewise-v3-oseth",
    "sweth",
    "pufeth",
    "ankreth",
    "tbtc",
    "ignition-fbtc",
    "solv-btc",
    "lombard-staked-btc",
    "susds",
    "staked-usds",
    "ethena-staked-usde",
    "staked-usde",
    "savings-dai",
    "hashnote-usyc",
    "circle-usyc",
    "blackrock-usd-institutional-digital-liquidity-fund",
    "figure-heloc",
    "figr_heloc",
    "figr-heloc",
})

EXCLUDED_DERIVATIVE_SYMBOLS = frozenset({
    "steth",
    "wsteth",
    "wbtc",
    "weth",
    "weeth",
    "eeth",
    "cbbtc",
    "cbeth",
    "reth",
    "meth",
    "cmeth",
    "rseth",
    "ezeth",
    "stsol",
    "jitosol",
    "msol",
    "bnsol",
    "wbeth",
    "sfrxeth",
    "oseth",
    "sweth",
    "pufeth",
    "ankreth",
    "tbtc",
    "fbtc",
    "solvbtc",
    "lbtc",
    "susds",
    "susde",
    "sdai",
    "usyc",
    "buidl",
    "figr_heloc",
})

STABLECOIN_IDS = frozenset({
    "tether",
    "usd-coin",
    "usds",
    "dai",
    "first-digital-usd",
    "ethena-usde",
    "true-usd",
    "paypal-usd",
    "usdd",
    "ripple-usd",
    "global-dollar",
    "usd1-wlfi",
    "falcon-finance",
    "open-usd",
    "bfusd",
    "usdgo",
    "sofiusd",
    "usual-usd",
    "pax-dollar",
    "frax",
    "crvusd",
    "gho",
    "liquity-usd",
    "gemini-dollar",
    "nusd",
    "susd",
    "usdtb",
    "apxusd",
    "usdk",
    "mkusd",
    "dola-borrowing-right",
    "ondo-us-dollar-yield",
    "mountain-protocol-usdm",
})

STABLECOIN_SYMBOLS = frozenset({
    "usdt",
    "usdc",
    "usds",
    "dai",
    "fdusd",
    "usde",
    "tusd",
    "pyusd",
    "usdd",
    "rlusd",
    "usdg",
    "usd1",
    "usdf",
    "ousd",
    "bfusd",
    "usdgo",
    "sofid",
    "usd0",
    "usdp",
    "frax",
    "crvusd",
    "gho",
    "lusd",
    "gusd",
    "susd",
    "usdtb",
    "usdy",
    "apxusd",
})

_TRACKED_DOM_ASSETS: Tuple[Tuple[str, str, Tuple[str, ...]], ...] = (
    ("BTC.D", "btc", ("bitcoin", "btc-bitcoin")),
    ("ETH.D", "eth", ("ethereum", "eth-ethereum")),
    ("SOL.D", "sol", ("solana", "sol-solana")),
    ("USDT.D", "usdt", ("tether", "usdt-tether")),
    ("USDC.D", "usdc", ("usd-coin", "usdc-usd-coin")),
    ("BNB.D", "bnb", ("binancecoin", "bnb-binance-coin")),
    ("XRP.D", "xrp", ("ripple", "xrp-xrp")),
    ("DOGE.D", "doge", ("dogecoin", "doge-dogecoin")),
    ("ADA.D", "ada", ("cardano", "ada-cardano")),
    ("TRX.D", "trx", ("tron", "trx-tron")),
)


def is_excluded_crypto_constituent(
    row: Dict[str, Any], extra_excluded_ids: Optional[set] = None
) -> bool:
    cid = str(row.get("id") or "").strip().lower()
    sym = str(row.get("symbol") or "").strip().lower()
    if not cid and not sym:
        return False
    if cid and (cid in EXCLUDED_DERIVATIVE_IDS or (extra_excluded_ids and cid in extra_excluded_ids)):
        return True
    stripped_cp = re.sub(r"^[a-z0-9_]+-", "", cid)
    if stripped_cp and (
        stripped_cp in EXCLUDED_DERIVATIVE_IDS
        or (extra_excluded_ids and stripped_cp in extra_excluded_ids)
    ):
        return True
    return bool(sym and sym in EXCLUDED_DERIVATIVE_SYMBOLS)


def is_stablecoin_constituent(row: Dict[str, Any]) -> bool:
    if is_excluded_crypto_constituent(row):
        return False
    cid = str(row.get("id") or "").strip().lower()
    sym = str(row.get("symbol") or "").strip().lower()
    if sym in ("xaut", "paxg") or "tether-gold" in cid or "pax-gold" in cid:
        return False
    if cid and cid in STABLECOIN_IDS:
        return True
    stripped_cp = re.sub(r"^[a-z0-9_]+-", "", cid)
    if stripped_cp and stripped_cp in STABLECOIN_IDS:
        return True
    return bool(sym and sym in STABLECOIN_SYMBOLS)


def _infer_prior_mcap(cap: float, pct_24h: Optional[float]) -> Optional[float]:
    if not math.isfinite(cap) or cap <= 0:
        return None
    if pct_24h is None or not math.isfinite(pct_24h) or pct_24h <= -99.0:
        return None
    denom = 1.0 + pct_24h / 100.0
    if not math.isfinite(denom) or denom <= 0:
        return None
    return cap / denom


def _group_prior_mcap(rows: List[Dict[str, Any]]) -> Tuple[float, float]:
    prior_total = 0.0
    covered_now = 0.0
    total_now = 0.0
    for r in rows:
        cap = float(r.get("market_cap") or 0.0)
        if not math.isfinite(cap) or cap <= 0:
            continue
        total_now += cap
        prev = _infer_prior_mcap(cap, r.get("market_cap_change_percentage_24h"))
        if prev is not None:
            prior_total += prev
            covered_now += cap
    coverage = (covered_now / total_now) if total_now > 0 else 0.0
    return prior_total, coverage


def _group_change_24h_pct(current_total: float, rows: List[Dict[str, Any]]) -> Optional[float]:
    if not math.isfinite(current_total) or current_total <= 0:
        return None
    prior_total, coverage = _group_prior_mcap(rows)
    if coverage < 0.85 or prior_total <= 0:
        return None
    scaled_prior = prior_total / coverage
    return round(((current_total - scaled_prior) / scaled_prior) * 100.0, 2)


def _normalize_coinpaprika_rows(raw_rows: List[Any]) -> List[Dict[str, Any]]:
    out: List[Dict[str, Any]] = []
    for item in raw_rows:
        if not isinstance(item, dict):
            continue
        quotes = (item.get("quotes") or {}).get("USD") or {}
        try:
            mcap = float(quotes.get("market_cap") or 0.0)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(mcap) or mcap <= 0:
            continue
        raw_chg = quotes.get("market_cap_change_24h")
        if raw_chg is None:
            raw_chg = quotes.get("percent_change_24h")
        try:
            chg = float(raw_chg) if raw_chg is not None else None
            if chg is not None and not math.isfinite(chg):
                chg = None
        except (TypeError, ValueError):
            chg = None
        out.append({
            "id": str(item.get("id") or ""),
            "symbol": str(item.get("symbol") or ""),
            "name": str(item.get("name") or ""),
            "market_cap": mcap,
            "market_cap_change_percentage_24h": chg,
        })
    return out


def compute_top125_dominance(
    raw_rows: List[Dict[str, Any]],
    source: str = "coingecko_top125",
    top_n: int = TV_TOP_N,
    extra_excluded_ids: Optional[set] = None,
) -> Optional[Dict[str, Any]]:
    """Compute exact TradingView CRYPTOCAP Top-125 ex-wrapped dominance & market caps."""
    if not isinstance(raw_rows, list) or not raw_rows:
        return None

    parsed: List[Dict[str, Any]] = []
    for r in raw_rows:
        if not isinstance(r, dict):
            continue
        try:
            cap = float(r.get("market_cap") or 0.0)
        except (TypeError, ValueError):
            continue
        if not math.isfinite(cap) or cap <= 0:
            continue
        raw_chg = r.get("market_cap_change_percentage_24h")
        try:
            chg = float(raw_chg) if raw_chg is not None else None
            if chg is not None and not math.isfinite(chg):
                chg = None
        except (TypeError, ValueError):
            chg = None
        parsed.append({
            "id": str(r.get("id") or "").strip(),
            "symbol": str(r.get("symbol") or "").strip(),
            "name": str(r.get("name") or "").strip(),
            "market_cap": cap,
            "market_cap_change_percentage_24h": chg,
        })

    parsed.sort(key=lambda x: x["market_cap"], reverse=True)
    seen_ids = set()
    excluded_count = 0
    filtered: List[Dict[str, Any]] = []
    for row in parsed:
        cid = row["id"].lower()
        if cid:
            if cid in seen_ids:
                continue
            seen_ids.add(cid)
        if is_excluded_crypto_constituent(row, extra_excluded_ids):
            excluded_count += 1
            continue
        filtered.append(row)

    top_rows = filtered[:top_n]
    if not top_rows:
        return None

    total_usd = sum(r["market_cap"] for r in top_rows)
    if total_usd <= 0:
        return None

    def _find_asset(sym_lower: str, ids: Tuple[str, ...]) -> Optional[Dict[str, Any]]:
        for r in top_rows:
            if r["id"].lower() in ids:
                return r
        for r in top_rows:
            if r["symbol"].lower() == sym_lower:
                return r
        return None

    btc_row = _find_asset("btc", ("bitcoin", "btc-bitcoin"))
    eth_row = _find_asset("eth", ("ethereum", "eth-ethereum"))
    btc_cap = float(btc_row["market_cap"]) if btc_row else 0.0
    eth_cap = float(eth_row["market_cap"]) if eth_row else 0.0

    total2_usd = max(0.0, total_usd - btc_cap)
    total3_usd = max(0.0, total_usd - btc_cap - eth_cap)
    others_rows = top_rows[TV_OTHERS_EXCLUDE_COUNT:]
    others_usd = sum(r["market_cap"] for r in others_rows)
    stable_rows = [r for r in top_rows if is_stablecoin_constituent(r)]
    stable_cap_usd = sum(r["market_cap"] for r in stable_rows)

    raw_total_prior, total_cov = _group_prior_mcap(top_rows)
    scaled_total_prior = (raw_total_prior / total_cov) if (total_cov >= 0.85 and raw_total_prior > 0) else None

    def _single_deltas(cap: float, chg: Optional[float]) -> Tuple[Optional[float], Optional[float]]:
        if not scaled_total_prior or scaled_total_prior <= 0:
            return None, None
        prev_cap = _infer_prior_mcap(cap, chg)
        if prev_cap is None:
            return None, None
        curr_pct = (cap / total_usd) * 100.0
        prev_pct = (prev_cap / scaled_total_prior) * 100.0
        rel_pct = round(((curr_pct - prev_pct) / prev_pct) * 100.0, 2) if prev_pct > 0 else None
        return rel_pct, round(curr_pct - prev_pct, 4)

    def _group_deltas(cap: float, rows: List[Dict[str, Any]]) -> Tuple[Optional[float], Optional[float]]:
        if not scaled_total_prior or scaled_total_prior <= 0:
            return None, None
        prior_t, cov = _group_prior_mcap(rows)
        if cov < 0.85 or prior_t <= 0:
            return None, None
        curr_pct = (cap / total_usd) * 100.0
        prev_pct = ((prior_t / cov) / scaled_total_prior) * 100.0
        rel_pct = round(((curr_pct - prev_pct) / prev_pct) * 100.0, 2) if prev_pct > 0 else None
        return rel_pct, round(curr_pct - prev_pct, 4)

    dominance_map: Dict[str, Dict[str, Any]] = {}
    for ticker, sym_lower, ids in _TRACKED_DOM_ASSETS:
        matched = _find_asset(sym_lower, ids)
        if not matched:
            continue
        cap = float(matched["market_cap"])
        rel_pct, pp = _single_deltas(cap, matched["market_cap_change_percentage_24h"])
        dominance_map[ticker] = {
            "value": round((cap / total_usd) * 100.0, 2),
            "change24hRelPct": rel_pct,
            "change24hPp": pp,
            "marketCapUsd": cap,
            "marketCapChange24hPct": (
                round(matched["market_cap_change_percentage_24h"], 2)
                if matched["market_cap_change_percentage_24h"] is not None
                else None
            ),
        }

    stable_rel, stable_pp = _group_deltas(stable_cap_usd, stable_rows)
    stable_chg = _group_change_24h_pct(stable_cap_usd, stable_rows)
    if stable_cap_usd > 0:
        dominance_map["STABLE.D"] = {
            "value": round((stable_cap_usd / total_usd) * 100.0, 2),
            "change24hRelPct": stable_rel,
            "change24hPp": stable_pp,
            "marketCapUsd": stable_cap_usd,
            "marketCapChange24hPct": stable_chg,
        }

    others_rel, others_pp = _group_deltas(others_usd, others_rows)
    others_chg = _group_change_24h_pct(others_usd, others_rows)
    if others_usd > 0:
        dominance_map["OTHERS.D"] = {
            "value": round((others_usd / total_usd) * 100.0, 2),
            "change24hRelPct": others_rel,
            "change24hPp": others_pp,
            "marketCapUsd": others_usd,
            "marketCapChange24hPct": others_chg,
        }

    total2_rows = [r for r in top_rows if r is not btc_row]
    total3_rows = [r for r in top_rows if r is not btc_row and r is not eth_row]

    return {
        "basis": "tv-top-125",
        "source": source,
        "coinCount": len(top_rows),
        "excludedCount": excluded_count,
        "btcDominance": (dominance_map.get("BTC.D") or {}).get("value"),
        "ethDominance": (dominance_map.get("ETH.D") or {}).get("value"),
        "usdtDominance": (dominance_map.get("USDT.D") or {}).get("value"),
        "solDominance": (dominance_map.get("SOL.D") or {}).get("value"),
        "usdcDominance": (dominance_map.get("USDC.D") or {}).get("value"),
        "bnbDominance": (dominance_map.get("BNB.D") or {}).get("value"),
        "xrpDominance": (dominance_map.get("XRP.D") or {}).get("value"),
        "stableDominance": (dominance_map.get("STABLE.D") or {}).get("value"),
        "othersDominance": (dominance_map.get("OTHERS.D") or {}).get("value"),
        "btcDominanceChange24hPct": (dominance_map.get("BTC.D") or {}).get("change24hRelPct"),
        "totalMarketCapUsd": total_usd,
        "total2Usd": total2_usd,
        "total3Usd": total3_usd,
        "othersUsd": others_usd,
        "stableCapUsd": stable_cap_usd,
        "marketCapChange24h": _group_change_24h_pct(total_usd, top_rows),
        "total2Change24hPct": _group_change_24h_pct(total2_usd, total2_rows),
        "total3Change24hPct": _group_change_24h_pct(total3_usd, total3_rows),
        "othersChange24hPct": others_chg,
        "stableCapChange24hPct": stable_chg,
        "dominanceMap": dominance_map,
        "activeCryptos": len(top_rows),
    }


async def fetch_global_crypto() -> Dict[str, Any]:
    global _stale_global_payload
    cache_key = "global_crypto"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    payload: Optional[Dict[str, Any]] = None
    async with _http_client(timeout=10.0) as client:
        # 1) Primary: CoinGecko Top-250 filtered down to exact TradingView Top-125 native universe
        try:
            rows = await _fetch_json_url(
                client,
                "https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&order=market_cap_desc&per_page=250&page=1&sparkline=false&price_change_percentage=24h",
            )
            if isinstance(rows, list) and rows:
                payload = compute_top125_dominance(rows, source="coingecko_top125")
        except Exception:
            payload = None

        # 2) Secondary: CoinPaprika Top-250 filtered down to exact Top-125 native universe
        if payload is None:
            try:
                cp_rows = await _fetch_json_url(
                    client, "https://api.coinpaprika.com/v1/tickers?limit=250"
                )
                if isinstance(cp_rows, list) and cp_rows:
                    normalized = _normalize_coinpaprika_rows(cp_rows)
                    payload = compute_top125_dominance(normalized, source="coinpaprika_top125")
            except Exception:
                payload = None

        # 3) Legacy fallback: CoinGecko global stats (if markets list endpoints fail or rate-limit)
        if payload is None:
            try:
                data = await _fetch_json_url(client, "https://api.coingecko.com/api/v3/global")
                raw = (data or {}).get("data") or {}
                pct_map = raw.get("market_cap_percentage") or {}
                cap_map = raw.get("total_market_cap") or {}
                btc_dom = float(pct_map.get("btc") or 0.0)
                eth_dom = float(pct_map.get("eth") or 0.0)
                usdt_dom = float(pct_map.get("usdt") or 0.0)
                if btc_dom > 0 or cap_map.get("usd"):
                    payload = {
                        "btcDominance": round(btc_dom, 2) if btc_dom > 0 else None,
                        "ethDominance": round(eth_dom, 2) if eth_dom > 0 else None,
                        "usdtDominance": round(usdt_dom, 2) if usdt_dom > 0 else None,
                        "totalMarketCapUsd": float(cap_map.get("usd") or 0.0),
                        "marketCapChange24h": round(float(raw.get("market_cap_change_percentage_24h_usd") or 0.0), 2),
                        "activeCryptos": int(raw.get("active_cryptocurrencies") or 0),
                    }
            except Exception:
                payload = None

        # 4) Fallback: CoinPaprika public global stats (avoids CoinGecko 429 outages)
        if payload is None:
            try:
                cp = await _fetch_json_url(client, "https://api.coinpaprika.com/v1/global")
                if isinstance(cp, dict) and cp.get("market_cap_usd"):
                    total_usd = float(cp.get("market_cap_usd") or 0.0)
                    btc_dom_raw = float(cp.get("bitcoin_dominance_percentage") or 0.0)
                    eth_dom_raw = float(cp.get("ethereum_dominance_percentage") or 0.0)
                    eth_dom_val: Optional[float] = round(eth_dom_raw, 2) if eth_dom_raw > 0 else None
                    usdt_dom_val: Optional[float] = None
                    if eth_dom_val is None and total_usd > 0:
                        try:
                            eth_row = await _fetch_json_url(client, "https://api.coinpaprika.com/v1/tickers/eth-ethereum")
                            eth_cap = float((((eth_row or {}).get("quotes") or {}).get("USD") or {}).get("market_cap") or 0.0)
                            if eth_cap > 0:
                                eth_dom_val = round((eth_cap / total_usd) * 100.0, 2)
                        except Exception:
                            pass
                    try:
                        tether = await _fetch_json_url(client, "https://api.coinpaprika.com/v1/tickers/usdt-tether")
                        usdt_cap = float((((tether or {}).get("quotes") or {}).get("USD") or {}).get("market_cap") or 0.0)
                        if usdt_cap > 0 and total_usd > 0:
                            usdt_dom_val = round((usdt_cap / total_usd) * 100.0, 2)
                    except Exception:
                        pass
                    payload = {
                        "btcDominance": round(btc_dom_raw, 2) if btc_dom_raw > 0 else None,
                        "ethDominance": eth_dom_val,
                        "usdtDominance": usdt_dom_val,
                        "totalMarketCapUsd": total_usd,
                        "marketCapChange24h": round(float(cp.get("market_cap_change_24h") or 0.0), 2),
                        "activeCryptos": int(cp.get("cryptocurrencies_number") or 0),
                    }
            except Exception:
                payload = None

        # Attach latest Fear & Greed sentiment cleanly (best-effort, non-blocking failure)
        if payload is not None:
            try:
                fng = await _fetch_json_url(client, "https://api.alternative.me/fng/?limit=1")
                fng_row = ((fng or {}).get("data") or [{}])[0]
                fng_val = int(fng_row.get("value") or 0)
                if fng_val > 0:
                    payload["fearGreed"] = {
                        "value": fng_val,
                        "classification": str(fng_row.get("value_classification") or "Neutral"),
                        "classificationAr": _fear_greed_label_ar(fng_val),
                    }
            except Exception:
                pass

    if payload is None:
        if _stale_global_payload is not None:
            return _stale_global_payload
        raise HTTPException(status_code=502, detail="Global market data temporarily unavailable")

    _stale_global_payload = payload
    _cache_set(cache_key, payload, SLOW_TTL)
    return payload


def _fear_greed_label_ar(val: int) -> str:
    if val <= 24:
        return "خوف شديد"
    if val <= 45:
        return "خوف"
    if val <= 55:
        return "محايد"
    if val <= 75:
        return "جشع"
    return "جشع شديد"


def _headline_sentiment(title: str) -> str:
    low = (title or "").lower()
    bull_words = ("surge", "rally", "soar", "breakout", "etf inflow", "record high", "gain", "bull", "upgrade", "approval")
    bear_words = ("crash", "plunge", "drop", "hack", "lawsuit", "sec charges", "ban", "liquidation", "bear", "downgrade", "slump")
    b_score = sum(1 for w in bull_words if w in low)
    s_score = sum(1 for w in bear_words if w in low)
    if b_score > s_score:
        return "bullish"
    if s_score > b_score:
        return "bearish"
    return "neutral"


def _to_yahoo_news_tickers(query: str) -> str:
    raw = (query or "").replace(",", " ").strip()
    if not raw:
        return "BTC-USD,ETH-USD,EURUSD=X,GC=F,^GSPC"
    out: List[str] = []
    seen = set()
    for token in raw.split()[:6]:
        _, body = strip_tag_and_prefix(token)
        clean = body.strip().upper()
        if not clean or clean in ("OR", "AND", "CRYPTO", "TOTAL", "TOTAL2", "TOTAL3", "BTC.D", "USDT.D", "OTHERS", "OTHERS.D"):
            continue
        base, quote = split_base_quote(clean)
        mapped = (
            f"{base}-USD"
            if (quote and base) or clean in ("BTC", "ETH", "SOL", "BNB", "XRP", "ADA", "DOGE", "AVAX", "LINK", "TRX")
            else clean
        )
        if mapped not in seen:
            seen.add(mapped)
            out.append(mapped)
    return ",".join(out) if out else "BTC-USD,ETH-USD,EURUSD=X,GC=F,^GSPC"


async def fetch_market_news(
    query: str = "BTCUSDT",
    asset_class: Optional[str] = None,
    lang: str = "en",
) -> Dict[str, Any]:
    from news_feeds import fetch_aggregated_news

    return await fetch_aggregated_news(
        query=query,
        asset_class=asset_class,
        lang=lang,
        client_factory=lambda timeout=4.5: _http_client(timeout=timeout),
    )


@router.get("/global", dependencies=[Depends(_require_market_access)])
async def market_global():
    return await fetch_global_crypto()


@router.get("/news", dependencies=[Depends(_require_market_access)])
async def market_news(
    q: str = Query("crypto OR bitcoin OR forex OR gold", description="Headline search query"),
    lang: str = Query("en", description="en | ar (optional cached free-LLM Arabic translation)"),
    asset_class: Optional[str] = Query(
        None,
        description="Optional asset class filter: crypto | forex | metals | us | sa | eg | index",
    ),
):
    data = await fetch_market_news(q, asset_class=asset_class, lang=lang)
    if lang.lower() != "ar" or not data.get("articles"):
        return data
    from llm import build_free_llm_router
    from news_translate import translate_articles_ar

    res = await translate_articles_ar(data["articles"], build_free_llm_router)
    out = {**data, "articles": res["articles"], "translated": res["translated"]}
    if res.get("reason"):
        out["translationUnavailable"] = res["reason"]
    return out


async def _get_yahoo_crumb(client: httpx.AsyncClient) -> Optional[str]:
    """Fetch a short-lived Yahoo Finance crumb + session cookies for quoteSummary."""
    cached = _cache_get("yahoo_crumb")
    if isinstance(cached, str) and cached:
        return cached
    try:
        await client.get("https://fc.yahoo.com", follow_redirects=True)
        resp = await client.get("https://query1.finance.yahoo.com/v1/test/getcrumb")
        crumb = resp.text.strip()
        if resp.status_code == 200 and crumb and "<" not in crumb:
            _cache_set("yahoo_crumb", crumb, 900.0)
            return crumb
    except Exception:
        pass
    return None


def _extract_latest_sec_fact(facts: Dict[str, Any], ns: str, tag: str) -> Optional[float]:
    try:
        units = facts.get(ns, {}).get(tag, {}).get("units", {})
        for unit_key in ("USD", "shares", "USD/shares"):
            items = units.get(unit_key)
            if isinstance(items, list) and items:
                dated = [x for x in items if x.get("val") is not None and x.get("end")]
                if dated:
                    dated.sort(key=lambda x: str(x.get("end")), reverse=True)
                    return float(dated[0]["val"])
    except Exception:
        pass
    return None


async def _fetch_sec_fundamentals(client: httpx.AsyncClient, ticker: str) -> Optional[Dict[str, Any]]:
    """Fallback US equity fundamentals using official SEC EDGAR companyfacts."""
    try:
        tickers_map = _cache_get("sec_ticker_map")
        if tickers_map is None:
            r = await client.get(
                "https://www.sec.gov/files/company_tickers.json",
                headers={"User-Agent": SEC_USER_AGENT},
            )
            if r.status_code == 200:
                raw_map = r.json() or {}
                tickers_map = {
                    str(v.get("ticker") or "").upper(): (
                        int(v["cik_str"]),
                        str(v.get("title") or ""),
                    )
                    for v in raw_map.values()
                    if isinstance(v, dict) and v.get("ticker") and v.get("cik_str") is not None
                }
                _cache_set("sec_ticker_map", tickers_map, 86400.0)
        hit = (tickers_map or {}).get(ticker.upper())
        if not hit:
            return None
        cik, company_name = hit
        cf = await client.get(
            f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json",
            headers={"User-Agent": SEC_USER_AGENT},
        )
        if cf.status_code != 200:
            return None
        facts = (cf.json() or {}).get("facts") or {}
        rev = _extract_latest_sec_fact(facts, "us-gaap", "Revenues") or _extract_latest_sec_fact(
            facts, "us-gaap", "RevenueFromContractWithCustomerExcludingAssessedTax"
        )
        net_inc = _extract_latest_sec_fact(facts, "us-gaap", "NetIncomeLoss")
        eps = _extract_latest_sec_fact(facts, "us-gaap", "EarningsPerShareDiluted")
        shares = _extract_latest_sec_fact(facts, "dei", "EntityCommonStockSharesOutstanding")
        margin = round(net_inc / rev, 4) if (rev and rev > 0 and net_inc is not None) else None
        return {
            "symbol": ticker,
            "name": company_name or ticker,
            "marketCap": None,
            "trailingPE": None,
            "forwardPE": None,
            "dividendYield": None,
            "totalRevenue": rev,
            "profitMargins": margin,
            "trailingEps": eps,
            "sharesOutstanding": shares,
            "nextEarningsDate": None,
            "source": "sec_edgar",
        }
    except Exception:
        return None


@router.get("/fundamentals", dependencies=[Depends(_require_market_access)])
async def market_fundamentals(
    symbol: str = Query(..., description="US Equity symbol e.g. AAPL, NVDA"),
):
    clean = _validate_yahoo_symbol(symbol.strip().upper())
    if len(clean) > 16:
        raise HTTPException(status_code=400, detail="Invalid symbol")
    cache_key = f"fund:{clean}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
        try:
            params: Dict[str, Any] = {
                "modules": "price,summaryDetail,financialData,defaultKeyStatistics,calendarEvents"
            }
            crumb = await _get_yahoo_crumb(client)
            if crumb:
                params["crumb"] = crumb
            raw = await _yahoo_get(client, f"/v10/finance/quoteSummary/{clean}", params)
            res = (raw.get("quoteSummary", {}).get("result") or [{}])[0] or {}
            price_m = res.get("price") or {}
            det_m = res.get("summaryDetail") or {}
            fin_m = res.get("financialData") or {}
            stat_m = res.get("defaultKeyStatistics") or {}
            cal_m = (res.get("calendarEvents") or {}).get("earnings") or {}
            earns = cal_m.get("earningsDate") or []
            payload = {
                "symbol": clean,
                "name": price_m.get("longName") or price_m.get("shortName") or clean,
                "marketCap": (price_m.get("marketCap") or {}).get("raw"),
                "trailingPE": (det_m.get("trailingPE") or {}).get("raw"),
                "forwardPE": (det_m.get("forwardPE") or {}).get("raw"),
                "dividendYield": (det_m.get("dividendYield") or {}).get("raw"),
                "totalRevenue": (fin_m.get("totalRevenue") or {}).get("raw"),
                "profitMargins": (fin_m.get("profitMargins") or {}).get("raw"),
                "trailingEps": (stat_m.get("trailingEps") or {}).get("raw"),
                "sharesOutstanding": (stat_m.get("sharesOutstanding") or {}).get("raw"),
                "nextEarningsDate": (earns[0] or {}).get("fmt") if earns else None,
            }
            _cache_set(cache_key, payload, SLOW_TTL)
            return payload
        except HTTPException as yahoo_exc:
            sec_payload = await _fetch_sec_fundamentals(client, clean)
            if sec_payload is not None:
                # Best-effort spot price from chart API so marketCap & PE can be estimated
                try:
                    chart_raw = await _yahoo_get(
                        client, f"/v8/finance/chart/{clean}", {"interval": "1d", "range": "5d"}
                    )
                    meta = (chart_raw.get("chart", {}).get("result") or [{}])[0].get("meta") or {}
                    spot = meta.get("regularMarketPrice")
                    shares = sec_payload.get("sharesOutstanding")
                    if isinstance(spot, (int, float)) and shares:
                        sec_payload["marketCap"] = round(float(spot) * float(shares))
                    if isinstance(spot, (int, float)) and sec_payload.get("trailingEps"):
                        eps = float(sec_payload["trailingEps"])
                        if eps > 0:
                            sec_payload["trailingPE"] = round(float(spot) / eps, 2)
                except Exception:
                    pass
                _cache_set(cache_key, sec_payload, SLOW_TTL)
                return sec_payload
            raise yahoo_exc
        except Exception:
            return {"symbol": clean, "name": clean, "marketCap": None}


async def _resolve_single_quote(
    raw_symbol: str,
    asset_class: Optional[str] = None,
) -> Tuple[Optional[Dict[str, Any]], bool]:
    """Resolve one quote, returning (quote_or_none, was_cached)."""
    raw_clean = raw_symbol.split("#", 1)[0].strip()
    if not raw_clean or len(raw_clean) > 96:
        return None, False
    norm_idx = normalize_crypto_index(raw_clean)
    cache_key = f"quote_one:{asset_class or 'auto'}:{norm_idx or raw_clean}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached, True

    q: Optional[Dict[str, Any]] = None
    if norm_idx:
        meta = CRYPTO_INDEX_META[norm_idx]
        async with _http_client(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
            q = await _fetch_quote(client, norm_idx, meta[0], meta[1])
    elif asset_class == "crypto" or _looks_like_crypto_symbol(raw_clean):
        q = await fetch_keyless_crypto_quote(raw_clean, _cache_get, _cache_set)

    if not q:
        async with _http_client(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
            q = await _fetch_quote(client, raw_clean.upper(), raw_clean.upper(), raw_clean.upper())

    if not q and not (raw_clean.upper() in _CURATED_NON_CRYPTO_SET):
        # Fallback to keyless crypto quote for bare emerging coin tickers (e.g. KAS, HYPE, PI)
        q = await fetch_keyless_crypto_quote(raw_clean, _cache_get, _cache_set)

    if q:
        _cache_set(cache_key, q, INTRADAY_TTL)
    return q, False


@router.get("/quote-one", dependencies=[Depends(_require_quote_access)])
async def market_quote_single(
    symbol: str = Query(..., description="Any ticker, e.g. AAPL, BTC.D, MEXC:KASUSDT, BYBIT:HYPEUSDT, EURUSD=X"),
    asset_class: Optional[str] = Query(None),
):
    raw_clean = symbol.split("#", 1)[0].strip()
    if not raw_clean or len(raw_clean) > 96:
        raise HTTPException(status_code=400, detail="Invalid symbol")
    q, _ = await _resolve_single_quote(raw_clean, asset_class=asset_class)
    if not q:
        raise HTTPException(status_code=404, detail=f"Quote not found for {raw_clean}")
    return q


@router.get("/quotes-batch", dependencies=[Depends(_require_quote_access)])
async def market_quotes_batch(
    symbols: str = Query(..., description="Comma-separated symbols (capped at 60)"),
    asset_class: Optional[str] = Query(None),
):
    raw_parts = [s.split("#", 1)[0].strip() for s in (symbols or "").split(",")]
    unique_symbols: List[str] = []
    seen = set()
    for part in raw_parts:
        if not part or len(part) > 96:
            continue
        if part not in seen:
            seen.add(part)
            unique_symbols.append(part)
        if len(unique_symbols) >= 60:
            break
    if not unique_symbols:
        raise HTTPException(status_code=400, detail="No valid symbols provided")

    # Single-flight MEXC bulk cache in crypto_providers guarantees <= 1 upstream
    # call per 12s even under concurrent resolution. Only pre-warm spot when at
    # least one uncached MEXC: symbol is present.
    uncached_mexc_spot = any(
        s.upper().startswith("MEXC:") and _cache_get(f"quote_one:{asset_class or 'auto'}:{s}") is None
        for s in unique_symbols
    )
    if uncached_mexc_spot:
        await fetch_mexc_spot_bulk_tickers()

    sem = asyncio.Semaphore(8)

    async def _load(sym: str) -> Tuple[str, Optional[Dict[str, Any]], bool]:
        async with sem:
            q, was_cached = await _resolve_single_quote(sym, asset_class=asset_class)
            return sym, q, was_cached

    results = await asyncio.gather(*(_load(s) for s in unique_symbols), return_exceptions=True)
    quotes_out: Dict[str, Dict[str, Any]] = {}
    all_cached = True
    for item in results:
        if not isinstance(item, tuple):
            all_cached = False
            continue
        sym, q, was_cached = item
        if not was_cached:
            all_cached = False
        if q is not None:
            quotes_out[sym] = q

    return {
        "quotes": quotes_out,
        "count": len(quotes_out),
        "cached": bool(unique_symbols) and all_cached,
    }


_MACRO_TITLE_AR_EXACT: Dict[str, str] = {
    "cpi m/m": "مؤشر أسعار المستهلكين (شهري)",
    "cpi y/y": "مؤشر أسعار المستهلكين (سنوي)",
    "core cpi m/m": "مؤشر أسعار المستهلكين الأساسي (شهري)",
    "core cpi y/y": "مؤشر أسعار المستهلكين الأساسي (سنوي)",
    "non-farm employment change": "التغير في الوظائف غير الزراعية (NFP)",
    "nonfarm payrolls": "الوظائف غير الزراعية (NFP)",
    "adp non-farm employment change": "التغير في وظائف القطاع الخاص (ADP)",
    "unemployment rate": "معدل البطالة",
    "unemployment claims": "إعانات البطالة الأسبوعية",
    "initial jobless claims": "طلبات إعانة البطالة الأولية",
    "fomc statement": "بيان الفيدرالي الأمريكي (FOMC)",
    "fomc meeting minutes": "محضر اجتماع الفيدرالي الأمريكي",
    "fomc press conference": "المؤتمر الصحفي للفيدرالي الأمريكي",
    "fomc economic projections": "التوقعات الاقتصادية للفيدرالي",
    "federal funds rate": "قرار الفائدة الفيدرالية",
    "interest rate decision": "قرار أسعار الفائدة",
    "gdp q/q": "الناتج المحلي الإجمالي (ربع سنوي)",
    "advance gdp q/q": "الناتج المحلي الإجمالي التقديري (ربع سنوي)",
    "prelim gdp q/q": "الناتج المحلي الإجمالي الأولي (ربع سنوي)",
    "final gdp q/q": "الناتج المحلي الإجمالي النهائي (ربع سنوي)",
    "retail sales m/m": "مبيعات التجزئة (شهري)",
    "core retail sales m/m": "مبيعات التجزئة الأساسية (شهري)",
    "ppi m/m": "مؤشر أسعار المنتجين (شهري)",
    "core ppi m/m": "مؤشر أسعار المنتجين الأساسي (شهري)",
    "ism manufacturing pmi": "مؤشر مديري المشتريات الصناعي (ISM)",
    "ism services pmi": "مؤشر مديري المشتريات الخدمي (ISM)",
    "manufacturing pmi": "مؤشر مديري المشتريات الصناعي (PMI)",
    "services pmi": "مؤشر مديري المشتريات الخدمي (PMI)",
    "flash manufacturing pmi": "القراءة الأولية لمديري المشتريات الصناعي",
    "flash services pmi": "القراءة الأولية لمديري المشتريات الخدمي",
    "official bank rate": "سعر الفائدة الرسمي (بنك إنجلترا)",
    "main refinancing rate": "سعر الفائدة الرئيسي (المركزي الأوروبي)",
    "monetary policy statement": "بيان السياسة النقدية",
    "consumer sentiment": "مؤشر ثقة المستهلك",
}


def _translate_macro_title_ar(title: str) -> str:
    clean = " ".join((title or "").split())
    if not clean:
        return clean
    low = clean.lower()
    if low in _MACRO_TITLE_AR_EXACT:
        return _MACRO_TITLE_AR_EXACT[low]
    suffix = ""
    base = clean
    for code, ar_sfx in ((" m/m", " (شهري)"), (" y/y", " (سنوي)"), (" q/q", " (ربع سنوي)")):
        if low.endswith(code):
            suffix = ar_sfx
            base = clean[: -len(code)].strip()
            low = base.lower()
            break
    if low in _MACRO_TITLE_AR_EXACT:
        return _MACRO_TITLE_AR_EXACT[low] + suffix
    keyword_map = (
        ("non-farm", "الوظائف غير الزراعية"),
        ("nonfarm", "الوظائف غير الزراعية"),
        ("unemployment claims", "إعانات البطالة الأسبوعية"),
        ("jobless claims", "طلبات إعانة البطالة"),
        ("unemployment rate", "معدل البطالة"),
        ("core cpi", "التضخم الأساسي (CPI)"),
        ("cpi", "مؤشر أسعار المستهلكين (CPI)"),
        ("core ppi", "أسعار المنتجين الأساسي (PPI)"),
        ("ppi", "مؤشر أسعار المنتجين (PPI)"),
        ("fomc", "بيان وقرارات الفيدرالي (FOMC)"),
        ("federal funds", "سعر الفائدة الفيدرالية"),
        ("retail sales", "مبيعات التجزئة"),
        ("gdp", "الناتج المحلي الإجمالي (GDP)"),
        ("pmi", "مؤشر مديري المشتريات (PMI)"),
        ("interest rate", "قرار سعر الفائدة"),
        ("press conference", "المؤتمر الصحفي للبنك المركزي"),
        ("pce price", "مؤشر نفقات الاستهلاك الشخصي (PCE)"),
        ("jolts", "فرص العمل المتاحة (JOLTS)"),
        ("trade balance", "الميزان التجاري"),
        ("building permits", "تصاريح البناء"),
        ("existing home", "مبيعات المنازل القائمة"),
        ("new home", "مبيعات المنازل الجديدة"),
        ("durable goods", "طلبات السلع المعمرة"),
        ("boj", "قرار المركزي الياباني (BoJ)"),
        ("ecb", "قرار المركزي الأوروبي (ECB)"),
    )
    for needle, ar_label in keyword_map:
        if needle in low:
            return f"{ar_label}{suffix}"
    return clean


@router.get("/calendar", dependencies=[Depends(_require_market_access)])
async def market_calendar():
    """Fetch verified current-week macroeconomic calendar events with short failure TTL & stale fallback."""
    global _stale_calendar_payload
    cache_key = "macro_calendar_v1"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    events: List[Dict[str, Any]] = []
    source = "unavailable"
    try:
        async with _http_client(timeout=8.0) as client:
            resp = await client.get("https://nfs.faireconomy.media/ff_calendar_thisweek.json")
            if resp.status_code == 200:
                rows = resp.json()
                if isinstance(rows, list):
                    for idx, r in enumerate(rows[:60]):
                        title = str(r.get("title") or "").strip()
                        country = str(r.get("country") or "USD").upper()
                        date_str = str(r.get("date") or "")
                        impact_raw = str(r.get("impact") or "Low").lower()
                        if not title or not date_str:
                            continue
                        try:
                            dt = datetime.fromisoformat(date_str.replace("Z", "+00:00"))
                            date_ms = int(dt.timestamp() * 1000)
                        except Exception:
                            continue
                        events.append(
                            {
                                "id": f"ff-{idx}",
                                "currency": country[:3],
                                "titleEn": title,
                                "titleAr": _translate_macro_title_ar(title),
                                "impact": "high" if "high" in impact_raw else "medium" if "medium" in impact_raw else "low",
                                "dateMs": date_ms,
                                "forecast": str(r.get("forecast") or ""),
                                "previous": str(r.get("previous") or ""),
                                "actual": str(r.get("actual") or ""),
                            }
                        )
                    if events:
                        source = "faireconomy"
            # Backup XML calendar feed if JSON endpoint is rate-limited
            if not events:
                import xml.etree.ElementTree as ET

                try:
                    ny_tz: Any = ZoneInfo("America/New_York")
                except ZoneInfoNotFoundError:
                    ny_tz = timezone(timedelta(hours=-5))

                xml_resp = await client.get("https://nfs.faireconomy.media/ff_calendar_thisweek.xml")
                if xml_resp.status_code == 200 and xml_resp.text.strip().startswith("<"):
                    root = ET.fromstring(xml_resp.text)
                    for idx, ev in enumerate(root.findall(".//event")[:60]):
                        title = (ev.findtext("title") or "").strip()
                        country = (ev.findtext("country") or "USD").strip().upper()
                        date_raw = (ev.findtext("date") or "").strip()
                        time_raw = (ev.findtext("time") or "").strip()
                        impact_raw = (ev.findtext("impact") or "Low").strip().lower()
                        if not title or not date_raw:
                            continue
                        try:
                            lower_t = time_raw.lower()
                            if not time_raw or lower_t in ("all day", "tentative", "day"):
                                dt = datetime.strptime(date_raw, "%m-%d-%Y").replace(tzinfo=ny_tz)
                            else:
                                dt = datetime.strptime(
                                    f"{date_raw} {time_raw}", "%m-%d-%Y %I:%M%p"
                                ).replace(tzinfo=ny_tz)
                            date_ms = int(dt.astimezone(timezone.utc).timestamp() * 1000)
                        except Exception:
                            continue
                        events.append(
                            {
                                "id": f"ffx-{idx}",
                                "currency": country[:3],
                                "titleEn": title,
                                "titleAr": _translate_macro_title_ar(title),
                                "impact": "high" if "high" in impact_raw else "medium" if "medium" in impact_raw else "low",
                                "dateMs": date_ms,
                                "forecast": (ev.findtext("forecast") or "").strip(),
                                "previous": (ev.findtext("previous") or "").strip(),
                                "actual": (ev.findtext("actual") or "").strip(),
                            }
                        )
                    if events:
                        source = "faireconomy_xml"
    except Exception:
        events = []
    if not events and _stale_calendar_payload is not None:
        return _stale_calendar_payload
    payload = {"events": events, "source": source}
    if events:
        _stale_calendar_payload = payload
    _cache_set(cache_key, payload, 1800.0 if events else 45.0)
    return payload


@router.get("/fear-greed", dependencies=[Depends(_require_market_access)])
async def market_fear_greed():
    """Keyless ($0) Alternative.me Crypto Fear & Greed Index with 30-day history."""
    cache_key = "market:fear_greed:30"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    history: List[Dict[str, Any]] = []
    async with _http_client(timeout=8.0) as client:
        try:
            r = await client.get("https://api.alternative.me/fng/?limit=30")
            if r.status_code == 200:
                for row in (r.json() or {}).get("data") or []:
                    val = int(row.get("value") or 0)
                    ts = int(row.get("timestamp") or 0) * 1000
                    history.append(
                        {
                            "value": val,
                            "classification": str(row.get("value_classification") or "Neutral"),
                            "classificationAr": _fear_greed_label_ar(val),
                            "timestamp": ts,
                        }
                    )
        except Exception:
            history = []
    current = history[0] if history else {"value": 50, "classification": "Neutral", "classificationAr": "محايد", "timestamp": int(time.time() * 1000)}
    payload = {"current": current, "history": history}
    _cache_set(cache_key, payload, 900.0 if history else 45.0)
    return payload


_DERIVATIVES_SYMBOLS = (
    "BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT", "XRPUSDT", "DOGEUSDT",
    "AVAXUSDT", "LINKUSDT", "ADAUSDT", "TRXUSDT", "SUIUSDT", "TONUSDT",
    "DOTUSDT", "LTCUSDT", "BCHUSDT", "NEARUSDT", "APTUSDT", "ARBUSDT",
    "OPUSDT", "INJUSDT", "ATOMUSDT", "FILUSDT", "UNIUSDT", "AAVEUSDT",
    "ETCUSDT", "XLMUSDT", "HBARUSDT", "ICPUSDT", "RENDERUSDT", "FETUSDT",
    "PEPEUSDT", "WIFUSDT", "SEIUSDT", "TIAUSDT", "JUPUSDT", "ENAUSDT",
    "TAOUSDT", "ONDOUSDT", "WLDUSDT", "1000SHIBUSDT", "1000BONKUSDT", "LDOUSDT",
)

_DERIVATIVES_HISTORY_METRICS = {
    "oi": ("https://fapi.binance.com/futures/data/openInterestHist", "sumOpenInterestValue"),
    "ls": ("https://fapi.binance.com/futures/data/globalLongShortAccountRatio", "longShortRatio"),
    "funding": ("https://fapi.binance.com/fapi/v1/fundingRate", "fundingRate"),
}
_DERIVATIVES_PERIODS = ("5m", "15m", "30m", "1h", "2h", "4h", "6h", "12h", "1d")


def parse_derivatives_history(metric: str, raw: Any) -> List[Dict[str, Any]]:
    """Normalise Binance OI / long-short / funding history rows to [{time, value}] ascending."""
    if metric not in _DERIVATIVES_HISTORY_METRICS or not isinstance(raw, list):
        return []
    field = _DERIVATIVES_HISTORY_METRICS[metric][1]
    out: List[Dict[str, Any]] = []
    for item in raw:
        if not isinstance(item, dict):
            continue
        try:
            ts = int(item.get("timestamp") if item.get("timestamp") is not None else item.get("fundingTime"))
            val = float(item.get(field))
        except (TypeError, ValueError):
            continue
        if math.isfinite(val):
            out.append({"time": ts, "value": val})
    out.sort(key=lambda r: r["time"])
    return out


@router.get("/derivatives/history", dependencies=[Depends(_require_market_access)])
async def market_derivatives_history(
    symbol: str = Query(..., description="Binance USDT-M perp, e.g. BTCUSDT"),
    metric: str = Query("oi", description="oi | funding | ls"),
    period: str = Query("1h"),
    limit: int = Query(200, ge=1, le=500),
):
    """Free Binance public history for OI / Funding / Long-Short sub-panes."""
    sym = re.sub(r"[^A-Z0-9]", "", symbol.upper())
    if not sym.endswith("USDT") or len(sym) > 20:
        raise HTTPException(status_code=400, detail="Invalid perpetual symbol")
    if metric not in _DERIVATIVES_HISTORY_METRICS:
        raise HTTPException(status_code=400, detail="metric must be oi, funding or ls")
    if period not in _DERIVATIVES_PERIODS:
        raise HTTPException(status_code=400, detail="Invalid period")
    cache_key = f"market:deriv-hist:{sym}:{metric}:{period}:{limit}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached
    url = _DERIVATIVES_HISTORY_METRICS[metric][0]
    params: Dict[str, Any] = {"symbol": sym, "limit": str(limit)}
    if metric != "funding":
        params["period"] = period
    points: List[Dict[str, Any]] = []
    try:
        async with _http_client(timeout=8.0) as client:
            r = await client.get(url, params=params)
            if r.status_code == 200:
                points = parse_derivatives_history(metric, r.json())
    except Exception:
        points = []
    payload = {"symbol": sym, "metric": metric, "period": period, "points": points}
    _cache_set(cache_key, payload, 120.0 if points else 15.0)
    return payload


def build_macro_gauges(dxy: Optional[Dict[str, Any]], glob: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Compose DXY / BTC.D / TOTAL gauges; missing sources yield null entries (never raise)."""
    glob = glob or {}
    gauges: Dict[str, Any] = {"DXY": None, "BTC.D": None, "TOTAL": None}
    if dxy and dxy.get("price") is not None:
        gauges["DXY"] = {"value": dxy.get("price"), "changePct": dxy.get("changePercent", dxy.get("changePct"))}
    if glob.get("btcDominance"):
        gauges["BTC.D"] = {
            "value": glob["btcDominance"],
            "changePct": glob.get("btcDominanceChange24hPct"),
        }
    if glob.get("totalMarketCapUsd"):
        gauges["TOTAL"] = {"value": glob["totalMarketCapUsd"], "changePct": glob.get("marketCapChange24h")}
    return {"gauges": gauges, "updatedAt": int(time.time() * 1000)}


@router.get("/macro", dependencies=[Depends(_require_market_access)])
async def market_macro():
    """Global macro gauges: DXY (Yahoo), BTC.D and TOTAL crypto market cap (public aggregators)."""
    cached = _cache_get("market:macro")
    if cached is not None:
        return cached
    dxy: Optional[Dict[str, Any]] = None
    glob: Optional[Dict[str, Any]] = None
    try:
        async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
            dxy = await _fetch_quote(client, "DX-Y.NYB", "US Dollar Index (DXY)", "مؤشر الدولار DXY")
    except Exception:
        dxy = None
    try:
        glob = await fetch_global_crypto()
    except Exception:
        glob = None
    payload = build_macro_gauges(dxy, glob)
    _cache_set("market:macro", payload, 60.0)
    return payload


@router.get("/derivatives", dependencies=[Depends(_require_market_access)])
async def market_derivatives():
    """Keyless ($0) perp funding rate, open interest, and Long/Short sentiment pulse."""
    cache_key = "market:derivatives:pulse"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    rows: List[Dict[str, Any]] = []
    async with _http_client(timeout=8.0) as client:
        # 1) Primary: Binance Futures premiumIndex + openInterest + globalLongShortAccountRatio
        prem_map: Dict[str, Dict[str, Any]] = {}
        try:
            r = await client.get("https://fapi.binance.com/fapi/v1/premiumIndex")
            if r.status_code == 200 and isinstance(r.json(), list):
                for item in r.json():
                    sym = str(item.get("symbol") or "").upper()
                    if sym in _DERIVATIVES_SYMBOLS:
                        prem_map[sym] = item
        except Exception:
            prem_map = {}

        if prem_map:
            sem = asyncio.Semaphore(8)

            async def _fetch_pair_meta(sym: str) -> Dict[str, Any]:
                async with sem:
                    return await _fetch_pair_meta_inner(sym)

            async def _fetch_pair_meta_inner(sym: str) -> Dict[str, Any]:
                pm = prem_map[sym]
                mark = float(pm.get("markPrice") or 0.0)
                fr = float(pm.get("lastFundingRate") or 0.0)
                next_ft = int(pm.get("nextFundingTime") or 0)
                oi_usd = 0.0
                ls_ratio: Optional[float] = None
                try:
                    oi_r, ls_r = await asyncio.gather(
                        client.get("https://fapi.binance.com/fapi/v1/openInterest", params={"symbol": sym}),
                        client.get("https://fapi.binance.com/futures/data/globalLongShortAccountRatio", params={"symbol": sym, "period": "1h", "limit": "1"}),
                        return_exceptions=True,
                    )
                    if isinstance(oi_r, httpx.Response) and oi_r.status_code == 200:
                        oi_qty = float((oi_r.json() or {}).get("openInterest") or 0.0)
                        oi_usd = oi_qty * mark
                    if isinstance(ls_r, httpx.Response) and ls_r.status_code == 200:
                        ls_arr = ls_r.json()
                        if isinstance(ls_arr, list) and ls_arr:
                            ls_ratio = round(float(ls_arr[0].get("longShortRatio") or 0.0), 3)
                except Exception:
                    pass
                return {
                    "symbol": sym,
                    "markPrice": mark,
                    "fundingRate": fr,
                    "annualizedFundingPct": round(fr * 3 * 365 * 100, 2),
                    "nextFundingTime": next_ft,
                    "openInterestUsd": round(oi_usd, 2),
                    "longShortRatio": ls_ratio,
                }

            rows = list(await asyncio.gather(*(_fetch_pair_meta(s) for s in _DERIVATIVES_SYMBOLS if s in prem_map)))

        # 2) Keyless fallback: Bybit v5 linear tickers if Binance Futures unreachable
        if not rows:
            try:
                rb = await client.get("https://api.bybit.com/v5/market/tickers", params={"category": "linear"})
                if rb.status_code == 200:
                    blist = ((rb.json() or {}).get("result") or {}).get("list") or []
                    wanted = set(_DERIVATIVES_SYMBOLS)
                    for item in blist:
                        sym = str(item.get("symbol") or "").upper()
                        if sym not in wanted:
                            continue
                        mark = float(item.get("markPrice") or item.get("lastPrice") or 0.0)
                        fr = float(item.get("fundingRate") or 0.0)
                        oi_usd = float(item.get("openInterestValue") or 0.0)
                        rows.append(
                            {
                                "symbol": sym,
                                "markPrice": mark,
                                "fundingRate": fr,
                                "annualizedFundingPct": round(fr * 3 * 365 * 100, 2),
                                "nextFundingTime": int(item.get("nextFundingTime") or 0),
                                "openInterestUsd": round(oi_usd, 2),
                                "longShortRatio": None,
                                "volume24hUsd": float(item.get("turnover24h") or 0.0),
                            }
                        )
            except Exception:
                rows = []

    rows.sort(key=lambda r: r.get("openInterestUsd", 0), reverse=True)
    payload = {"rows": rows, "updatedAt": int(time.time() * 1000)}
    _cache_set(cache_key, payload, 120.0 if rows else 20.0)
    return payload


_SECTOR_MAP = {
    "btc": "Layer 1", "eth": "Layer 1", "sol": "Layer 1", "bnb": "Exchange / Infra",
    "xrp": "Payments", "ada": "Layer 1", "doge": "Meme", "avax": "Layer 1",
    "link": "DeFi", "trx": "Layer 1", "ton": "Layer 1", "shib": "Meme",
    "dot": "Layer 1", "uni": "DeFi", "aave": "DeFi", "mkr": "DeFi", "ldo": "DeFi",
    "arb": "Layer 2", "op": "Layer 2", "matic": "Layer 2", "pol": "Layer 2", "strk": "Layer 2",
    "tao": "AI & Data", "fet": "AI & Data", "rndr": "AI & Data", "render": "AI & Data",
    "near": "AI & Data", "grt": "AI & Data", "sui": "Layer 1", "apt": "Layer 1",
    "pepe": "Meme", "wif": "Meme", "floki": "Meme", "bonk": "Meme",
    "xlm": "Payments", "ltc": "Payments", "bch": "Payments", "okb": "Exchange / Infra",
}


@router.get("/heatmap", dependencies=[Depends(_require_market_access)])
async def market_heatmap(
    timeframe: str = Query("24h", pattern="^(1h|4h|24h|7d)$"),
    limit: int = Query(60, ge=10, le=100),
):
    """Keyless ($0) crypto market-cap heatmap with 1h/4h/24h/7d returns and sector tags."""
    cache_key = f"market:heatmap:{timeframe}:{limit}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    items: List[Dict[str, Any]] = []
    async with _http_client(timeout=10.0) as client:
        try:
            r = await client.get(
                "https://api.coingecko.com/api/v3/coins/markets",
                params={
                    "vs_currency": "usd",
                    "order": "market_cap_desc",
                    "per_page": str(min(100, limit + 12)),
                    "page": "1",
                    "sparkline": "false",
                    "price_change_percentage": "1h,24h,7d",
                },
            )
            if r.status_code == 200 and isinstance(r.json(), list):
                stable_ids = {"tether", "usd-coin", "dai", "first-digital-usd", "ethena-usde", "true-usd", "usdd"}
                for coin in r.json():
                    cid = str(coin.get("id") or "").lower()
                    sym = str(coin.get("symbol") or "").lower()
                    if cid in stable_ids or sym in ("usdt", "usdc", "fdusd", "dai", "busd", "usde"):
                        continue
                    c1h = float(coin.get("price_change_percentage_1h_in_currency") or 0.0)
                    c24 = float(coin.get("price_change_percentage_24h_in_currency") or coin.get("price_change_percentage_24h") or 0.0)
                    c7d = float(coin.get("price_change_percentage_7d_in_currency") or 0.0)
                    c4h = round((c1h * 0.4 + c24 * 0.6), 2)
                    chg = c1h if timeframe == "1h" else c4h if timeframe == "4h" else c7d if timeframe == "7d" else c24
                    items.append(
                        {
                            "id": cid,
                            "symbol": f"{sym.upper()}USDT",
                            "name": str(coin.get("name") or sym.upper()),
                            "price": float(coin.get("current_price") or 0.0),
                            "marketCap": float(coin.get("market_cap") or 0.0),
                            "volume24h": float(coin.get("total_volume") or 0.0),
                            "changePct": round(chg, 2),
                            "change1h": round(c1h, 2),
                            "change4h": c4h,
                            "change24h": round(c24, 2),
                            "change7d": round(c7d, 2),
                            "sector": _SECTOR_MAP.get(sym, "Layer 1"),
                        }
                    )
                    if len(items) >= limit:
                        break
        except Exception:
            items = []

        # Keyless Binance Vision fallback if CoinGecko rate-limited
        if not items:
            try:
                rb = await client.get("https://data-api.binance.vision/api/v3/ticker/24hr")
                if rb.status_code == 200 and isinstance(rb.json(), list):
                    usdt_rows = [
                        row for row in rb.json()
                        if str(row.get("symbol") or "").endswith("USDT")
                        and not any(x in str(row.get("symbol") or "") for x in ("UPUSDT", "DOWNUSDT", "USDCUSDT", "FDUSDUSDT"))
                    ]
                    usdt_rows.sort(key=lambda x: float(x.get("quoteVolume") or 0.0), reverse=True)
                    for row in usdt_rows[:limit]:
                        sym_pair = str(row.get("symbol") or "").upper()
                        base = sym_pair[:-4].lower()
                        qv = float(row.get("quoteVolume") or 0.0)
                        c24 = float(row.get("priceChangePercent") or 0.0)
                        items.append(
                            {
                                "id": base,
                                "symbol": sym_pair,
                                "name": base.upper(),
                                "price": float(row.get("lastPrice") or 0.0),
                                "marketCap": qv * 18.0,
                                "volume24h": qv,
                                "changePct": round(c24, 2),
                                "change24h": round(c24, 2),
                                "sector": _SECTOR_MAP.get(base, "Layer 1"),
                            }
                        )
            except Exception:
                items = []

    payload = {"timeframe": timeframe, "items": items}
    _cache_set(cache_key, payload, 120.0 if items else 20.0)
    return payload


@router.get("/correlation", dependencies=[Depends(_require_market_access)])
async def market_correlation(
    symbols: str = Query("BTCUSDT,ETHUSDT,SOLUSDT,BNBUSDT,SPY,GLD"),
    days: int = Query(30, ge=10, le=90),
):
    """Pearson return correlation matrix across crypto/macro tickers ($0)."""
    sym_list = [s.strip().upper() for s in symbols.split(",") if s.strip()][:8]
    if len(sym_list) < 2:
        raise HTTPException(status_code=400, detail="At least 2 symbols required")
    cache_key = f"market:corr:{','.join(sym_list)}:{days}"
    cached = _cache_get(cache_key)
    if cached is not None:
        return cached

    async def _load_returns(sym: str) -> Tuple[str, Dict[str, float]]:
        cls = "crypto" if sym.endswith(("USDT", "USDC", "USD")) and "=" not in sym else "us"
        if sym in ("GC=F", "SI=F", "CL=F"):
            cls = "metals"
        elif sym.endswith("=X"):
            cls = "forex"
        elif sym.startswith("^"):
            cls = "indices"
        try:
            data = await fetch_ohlcv(sym, "1d", asset_class=cls)
            bars = (data or {}).get("candles") or []
            tail = bars[-(days + 1):]
            rets: Dict[str, float] = {}
            for i in range(1, len(tail)):
                c0 = float(tail[i - 1]["close"])
                c1 = float(tail[i]["close"])
                if c0 > 0:
                    day_key = datetime.fromtimestamp(float(tail[i]["timestamp"]) / 1000.0, tz=timezone.utc).strftime("%Y-%m-%d")
                    rets[day_key] = (c1 - c0) / c0
            return sym, rets
        except Exception:
            return sym, {}

    series_list = await asyncio.gather(*(_load_returns(s) for s in sym_list))
    ret_map = dict(series_list)
    n = len(sym_list)
    matrix: List[List[float]] = [[1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]
    for i in range(n):
        for j in range(i + 1, n):
            ra = ret_map.get(sym_list[i], {})
            rb = ret_map.get(sym_list[j], {})
            common = [k for k in ra if k in rb]
            if len(common) < 4:
                corr = 0.0
            else:
                xs = [ra[k] for k in common]
                ys = [rb[k] for k in common]
                mx = sum(xs) / len(xs)
                my = sum(ys) / len(ys)
                num = sum((x - mx) * (y - my) for x, y in zip(xs, ys))
                den = math.sqrt(sum((x - mx) ** 2 for x in xs) * sum((y - my) ** 2 for y in ys))
                corr = round(num / den, 2) if den > 1e-12 else 0.0
            matrix[i][j] = corr
            matrix[j][i] = corr

    payload = {"symbols": sym_list, "days": days, "matrix": matrix}
    _cache_set(cache_key, payload, 300.0)
    return payload
