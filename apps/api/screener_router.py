"""FastAPI endpoints for the Phase G adaptive quant screener engine."""

from __future__ import annotations

import re
from typing import Any, Dict

from fastapi import APIRouter, HTTPException, Query, Request

from auth_core import MARKET_RATE_BUCKETS, check_sliding_window, extract_client_ip
from screener_intelligence import TIMEFRAME_SECONDS, get_screener_engine

router = APIRouter(prefix="/api/v1/screener", tags=["screener"])

_SYMBOL_RE = re.compile(r"^[A-Za-z0-9.^=_-]{1,32}$")


def _rate_limit(request: Request) -> None:
    ip = extract_client_ip(request.headers, request.client.host if request.client else None)
    check_sliding_window(MARKET_RATE_BUCKETS, f"scr_ip:{ip}", 60, 60.0, "Screener rate limit exceeded")


@router.get("/intelligence")
async def screener_intelligence(
    request: Request,
    timeframe: str = Query("1h", pattern="^(15m|1h|4h|1d)$"),
    limit: int = Query(80, ge=1, le=200),
    market: str = Query("crypto", pattern="^(crypto|forex|us|metals|indices|egx|tadawul)$"),
) -> Dict[str, Any]:
    """Return adaptive IC + Z-Space KNN quant screener rankings & regime telemetry."""
    _rate_limit(request)
    engine = get_screener_engine()
    return await engine.scan_market(timeframe=timeframe, limit=limit, market=market)


@router.get("/intelligence/{symbol}")
async def screener_intelligence_symbol(
    symbol: str,
    request: Request,
    timeframe: str = Query("1h", pattern="^(15m|1h|4h|1d)$"),
    market: str = Query("crypto", pattern="^(crypto|forex|us|metals|indices|egx|tadawul)$"),
) -> Dict[str, Any]:
    """On-demand Tier-2 deep positioning enrichment + full analogue breakdown for one symbol."""
    _rate_limit(request)
    clean_sym = (symbol or "").strip().upper()
    if not _SYMBOL_RE.match(clean_sym) or ".." in clean_sym:
        raise HTTPException(status_code=400, detail="Invalid symbol")
    if timeframe not in TIMEFRAME_SECONDS:
        raise HTTPException(status_code=400, detail="Unsupported timeframe")
    engine = get_screener_engine()
    return await engine.analyze_symbol(symbol=clean_sym, timeframe=timeframe, market=market)


@router.get("/engine-health")
async def screener_engine_health(
    request: Request,
    timeframe: str = Query("1h", pattern="^(15m|1h|4h|1d)$"),
    market: str = Query("crypto", pattern="^(crypto|forex|us|metals|indices|egx|tadawul)$"),
) -> Dict[str, Any]:
    """Rolling OOS hit rate, realized EV, analogue count, exchange health & persistence mode."""
    _rate_limit(request)
    engine = get_screener_engine()
    return await engine.get_engine_health(market=market, timeframe=timeframe)
