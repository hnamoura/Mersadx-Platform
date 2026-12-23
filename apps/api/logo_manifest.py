"""Daily server-cached $0 cryptocurrency logo manifest.

Fetches top ~750-1,000 coins from public CoinGecko ``/api/v3/coins/markets``
(paginated with polite pacing and 429 backoff) with CoinPaprika fallback.
Caches the compact manifest in memory for 24h with an ``asyncio.Lock``
single-flight guard and stale-while-revalidate fallback so rate limits never
fail or block requests.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
from typing import Any, Dict, List, Optional, Tuple
from urllib.parse import urlparse

import httpx
from fastapi import APIRouter
from fastapi.responses import JSONResponse

logger = logging.getLogger("mersadx.logo_manifest")

router = APIRouter(prefix="/api/v1/market", tags=["market"])

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
    "(KHTML, like Gecko) Chrome/124.0 Safari/537.36 MersadX/0.2"
)

MANIFEST_TTL_SEC = 86_400.0  # 24 hours
_COINGECKO_PAGES = 4  # 4 x 250 = top 1,000 coins by market cap
_COINGECKO_PER_PAGE = 250
_COINGECKO_PAGE_DELAY_SEC = 0.45
_COINGECKO_429_BACKOFF_SEC = 1.5
_MAX_RETRY_AFTER_SEC = 5.0
_RETRY_BACKOFF_ON_ERROR_SEC = 300.0  # 5m backoff when refreshing stale cache fails
_EMPTY_RETRY_BACKOFF_SEC = 60.0  # 1m backoff if cold start fails completely
_MAX_URL_LEN = 512
_MAX_TICKERS = 1_200
_MAX_IDS = 1_200
_MULTIPLIER_PREFIX_RE = re.compile(r"^(?:1000000|10000|1000|1M)(?=[A-Z0-9]{2,})", re.IGNORECASE)
_PERP_SUFFIX_RE = re.compile(r"(?:\.P|[-_](?:SWAP|PERP|FUT|FUTURE))$", re.IGNORECASE)
_VALID_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]{0,95}$")

CACHE_CONTROL_HEADER = "public, max-age=3600, stale-while-revalidate=86400"

_EMPTY_MANIFEST: Dict[str, Any] = {"updatedAt": 0, "tickers": {}, "ids": {}}

# In-memory cache state
_cache_lock = asyncio.Lock()
_cached_manifest: Optional[Dict[str, Any]] = None
_cache_expires_at: float = 0.0
_next_retry_at: float = 0.0
_background_refresh_task: Optional[asyncio.Task[None]] = None


def is_safe_https_image_url(value: Any) -> bool:
    """Strictly allow well-formed ``https://`` URLs only."""
    if not isinstance(value, str):
        return False
    url = value.strip()
    if not url or len(url) > _MAX_URL_LEN:
        return False
    if any(ch.isspace() or ord(ch) < 32 for ch in url):
        return False
    try:
        parsed = urlparse(url)
    except Exception:
        return False
    if parsed.scheme.lower() != "https":
        return False
    if not parsed.netloc or "." not in parsed.netloc:
        return False
    if parsed.username or parsed.password:
        return False
    return True


def normalize_logo_ticker(raw: Optional[str]) -> str:
    """Normalize a crypto ticker for logo manifest lookup (strips .P & 1000*/1M)."""
    if not raw:
        return ""
    s = str(raw).strip().upper()
    if not s or s.startswith(("CG:", "GT:")):
        return ""
    s = _PERP_SUFFIX_RE.sub("", s)
    s = _MULTIPLIER_PREFIX_RE.sub("", s)
    return re.sub(r"[^A-Z0-9]", "", s)


def get_cached_logo_url(
    ticker: Optional[str] = None,
    coin_id: Optional[str] = None,
) -> Optional[str]:
    """Read a logo URL directly from the in-memory manifest without blocking."""
    manifest = _cached_manifest
    if not manifest:
        return None
    if coin_id:
        cid = str(coin_id).strip().lower()
        hit = manifest.get("ids", {}).get(cid)
        if is_safe_https_image_url(hit):
            return hit
    if ticker:
        norm = normalize_logo_ticker(ticker)
        if norm:
            hit = manifest.get("tickers", {}).get(norm)
            if is_safe_https_image_url(hit):
                return hit
    return None


def reset_logo_manifest_cache() -> None:
    """Reset in-memory cache state (primarily for deterministic unit tests)."""
    global _cached_manifest, _cache_expires_at, _next_retry_at, _background_refresh_task
    _cached_manifest = None
    _cache_expires_at = 0.0
    _next_retry_at = 0.0
    if _background_refresh_task is not None and not _background_refresh_task.done():
        _background_refresh_task.cancel()
    _background_refresh_task = None


def set_cached_manifest_for_tests(
    tickers: Dict[str, str],
    ids: Optional[Dict[str, str]] = None,
    updated_at: int = 1_700_000_000_000,
    expires_in: float = MANIFEST_TTL_SEC,
) -> None:
    """Populate in-memory cache directly for unit tests."""
    global _cached_manifest, _cache_expires_at, _next_retry_at
    _cached_manifest = {
        "updatedAt": int(updated_at),
        "tickers": {k.upper(): v for k, v in tickers.items() if is_safe_https_image_url(v)},
        "ids": {k.lower(): v for k, v in (ids or {}).items() if is_safe_https_image_url(v)},
    }
    now = time.monotonic()
    _cache_expires_at = now + expires_in
    _next_retry_at = 0.0


def _merge_coin_entry(
    tickers: Dict[str, str],
    ids: Dict[str, str],
    raw_symbol: Any,
    raw_id: Any,
    raw_image: Any,
) -> None:
    if not is_safe_https_image_url(raw_image):
        return
    url = str(raw_image).strip()
    sym = str(raw_symbol or "").strip().upper()
    sym = re.sub(r"[^A-Z0-9]", "", sym)
    if sym and sym not in tickers and len(tickers) < _MAX_TICKERS:
        tickers[sym] = url
    cid = str(raw_id or "").strip().lower()
    if cid and _VALID_ID_RE.match(cid) and cid not in ids and len(ids) < _MAX_IDS:
        ids[cid] = url


async def _fetch_coingecko_manifest(
    client: httpx.AsyncClient,
    pages: int = _COINGECKO_PAGES,
    page_delay: float = _COINGECKO_PAGE_DELAY_SEC,
) -> Tuple[Dict[str, str], Dict[str, str]]:
    tickers: Dict[str, str] = {}
    ids: Dict[str, str] = {}

    for page in range(1, pages + 1):
        if page > 1 and page_delay > 0:
            await asyncio.sleep(page_delay)

        rows: Optional[List[Dict[str, Any]]] = None
        for attempt in range(2):
            try:
                resp = await client.get(
                    "https://api.coingecko.com/api/v3/coins/markets",
                    params={
                        "vs_currency": "usd",
                        "order": "market_cap_desc",
                        "per_page": str(_COINGECKO_PER_PAGE),
                        "page": str(page),
                        "sparkline": "false",
                    },
                )
            except Exception as exc:
                logger.debug("CoinGecko logo manifest page %d request failed: %s", page, exc)
                break

            if resp.status_code == 200:
                try:
                    data = resp.json()
                    if isinstance(data, list):
                        rows = data
                except Exception:
                    rows = None
                break

            if resp.status_code == 429 and attempt == 0:
                retry_after = 0.0
                try:
                    raw_ra = resp.headers.get("retry-after", "")
                    retry_after = float(raw_ra) if raw_ra else _COINGECKO_429_BACKOFF_SEC
                except (TypeError, ValueError):
                    retry_after = _COINGECKO_429_BACKOFF_SEC
                delay = min(max(0.0, retry_after), _MAX_RETRY_AFTER_SEC)
                if delay > 0:
                    await asyncio.sleep(delay)
                continue

            logger.debug("CoinGecko logo manifest page %d returned HTTP %d", page, resp.status_code)
            break

        if not rows:
            # Keep whatever earlier pages already returned; stop hammering CoinGecko.
            break

        for row in rows:
            if not isinstance(row, dict):
                continue
            _merge_coin_entry(tickers, ids, row.get("symbol"), row.get("id"), row.get("image"))

        if len(rows) < _COINGECKO_PER_PAGE:
            break

    return tickers, ids


async def _fetch_coinpaprika_manifest(
    client: httpx.AsyncClient,
    max_coins: int = 900,
) -> Tuple[Dict[str, str], Dict[str, str]]:
    tickers: Dict[str, str] = {}
    ids: Dict[str, str] = {}
    try:
        resp = await client.get("https://api.coinpaprika.com/v1/coins")
        if resp.status_code != 200:
            logger.debug("CoinPaprika logo manifest returned HTTP %d", resp.status_code)
            return tickers, ids
        data = resp.json()
    except Exception as exc:
        logger.debug("CoinPaprika logo manifest request failed: %s", exc)
        return tickers, ids

    if not isinstance(data, list):
        return tickers, ids

    ranked: List[Tuple[int, Dict[str, Any]]] = []
    for row in data:
        if not isinstance(row, dict):
            continue
        if row.get("is_active") is False:
            continue
        if row.get("type") not in (None, "coin", "token"):
            continue
        try:
            rank = int(row.get("rank") or 0)
        except (TypeError, ValueError):
            rank = 0
        if rank <= 0:
            continue
        ranked.append((rank, row))

    ranked.sort(key=lambda item: item[0])
    for _, row in ranked[:max_coins]:
        cid = str(row.get("id") or "").strip()
        if not cid or not re.match(r"^[a-z0-9][a-z0-9_-]{1,95}$", cid, re.IGNORECASE):
            continue
        logo_url = f"https://static.coinpaprika.com/coin/{cid}/logo.png"
        slug_id = cid.split("-", 1)[-1].lower()
        _merge_coin_entry(tickers, ids, row.get("symbol"), slug_id, logo_url)
        if cid.lower() not in ids and is_safe_https_image_url(logo_url) and len(ids) < _MAX_IDS:
            ids[cid.lower()] = logo_url

    return tickers, ids


async def _build_manifest() -> Optional[Dict[str, Any]]:
    async with httpx.AsyncClient(timeout=10.0, headers={"User-Agent": USER_AGENT}) as client:
        cg_tickers, cg_ids = await _fetch_coingecko_manifest(client)
        tickers: Dict[str, str] = dict(cg_tickers)
        ids: Dict[str, str] = dict(cg_ids)

        # Fallback to CoinPaprika when CoinGecko fails or returns too few coins.
        if len(tickers) < 50:
            cp_tickers, cp_ids = await _fetch_coinpaprika_manifest(client)
            for sym, url in cp_tickers.items():
                if sym not in tickers and len(tickers) < _MAX_TICKERS:
                    tickers[sym] = url
            for cid, url in cp_ids.items():
                if cid not in ids and len(ids) < _MAX_IDS:
                    ids[cid] = url

    if not tickers and not ids:
        return None

    return {
        "updatedAt": int(time.time() * 1000),
        "tickers": tickers,
        "ids": ids,
    }


async def _refresh_manifest_locked() -> Dict[str, Any]:
    global _cached_manifest, _cache_expires_at, _next_retry_at
    now = time.monotonic()
    # Double-checked cache freshness inside the single-flight lock.
    if _cached_manifest is not None and now < _cache_expires_at:
        return _cached_manifest
    if _next_retry_at > now:
        return _cached_manifest if _cached_manifest is not None else dict(_EMPTY_MANIFEST)

    fresh = await _build_manifest()
    after = time.monotonic()
    if fresh is not None:
        _cached_manifest = fresh
        _cache_expires_at = after + MANIFEST_TTL_SEC
        _next_retry_at = 0.0
        return fresh

    # Upstream failed: preserve stale manifest if present, back off retries.
    if _cached_manifest is not None:
        _next_retry_at = after + _RETRY_BACKOFF_ON_ERROR_SEC
        return _cached_manifest

    _next_retry_at = after + _EMPTY_RETRY_BACKOFF_SEC
    return dict(_EMPTY_MANIFEST)


async def get_logo_manifest() -> Dict[str, Any]:
    """Return the cached 24h logo manifest with single-flight + SWR semantics."""
    now = time.monotonic()
    if _cached_manifest is not None and now < _cache_expires_at:
        return _cached_manifest
    if _cached_manifest is not None and _next_retry_at > now:
        return _cached_manifest

    async with _cache_lock:
        return await _refresh_manifest_locked()


def _schedule_background_refresh() -> None:
    global _background_refresh_task
    if _background_refresh_task is not None and not _background_refresh_task.done():
        return
    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return

    async def _runner() -> None:
        async with _cache_lock:
            await _refresh_manifest_locked()

    _background_refresh_task = loop.create_task(_runner())


@router.get("/logo-manifest")
async def logo_manifest_endpoint() -> JSONResponse:
    """Serve the compact daily-cached crypto logo manifest."""
    now = time.monotonic()
    if _cached_manifest is not None:
        if now >= _cache_expires_at and now >= _next_retry_at:
            # Stale-while-revalidate: serve stale immediately, refresh in background.
            _schedule_background_refresh()
        return JSONResponse(
            content=_cached_manifest,
            headers={"Cache-Control": CACHE_CONTROL_HEADER},
        )

    payload = await get_logo_manifest()
    return JSONResponse(
        content=payload,
        headers={"Cache-Control": CACHE_CONTROL_HEADER},
    )
