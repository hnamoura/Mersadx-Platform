"""FastAPI endpoints for the Phase G adaptive quant screener engine."""

from __future__ import annotations

import re
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Request
from pydantic import BaseModel

from admin import require_admin
from auth_core import MARKET_RATE_BUCKETS, check_sliding_window, extract_client_ip
from screener_bg_scanner import get_bg_scanner
from screener_intelligence import (
    MAX_EXTRA_SYMBOLS,
    TIMEFRAME_SECONDS,
    get_screener_engine,
    run_screener_scan,
)
from screener_telegram import get_telegram_dispatcher

router = APIRouter(prefix="/api/v1/screener", tags=["screener"])
telegram_router = APIRouter(prefix="/api/screener/telegram", tags=["screener"])
admin_screener_router = APIRouter(prefix="/api/screener/admin", tags=["screener"])


class AdminResetRequest(BaseModel):
    reset_telegram: bool = True
    reset_ic_weights: bool = True
    reset_transitions: bool = True
    notify_telegram: bool = True

_SYMBOL_RE = re.compile(r"^[A-Za-z0-9.^=_-]{1,32}$")
_EXTRA_SYMBOL_RE = re.compile(r"^[A-Za-z0-9.:^=_-]{1,32}$")


def _rate_limit(request: Request) -> None:
    ip = extract_client_ip(request.headers, request.client.host if request.client else None)
    check_sliding_window(MARKET_RATE_BUCKETS, f"scr_ip:{ip}", 60, 60.0, "Screener rate limit exceeded")


@router.get("/intelligence")
async def screener_intelligence(
    request: Request,
    timeframe: str = Query("1h", pattern="^(15m|1h|4h|1d)$"),
    limit: int = Query(500, ge=1, le=500),
    market: str = Query("crypto", pattern="^(crypto|forex|us|metals|indices|egx|tadawul)$"),
    extra_symbols: Optional[str] = Query(None, max_length=600),
) -> Dict[str, Any]:
    """Return adaptive IC + Z-Space KNN quant screener rankings & regime telemetry."""
    _rate_limit(request)
    parsed_extras: List[str] = []
    if extra_symbols:
        seen = set()
        for raw in extra_symbols.split(","):
            s = raw.strip().upper()
            if not s or ".." in s or not _EXTRA_SYMBOL_RE.match(s) or s in seen:
                continue
            seen.add(s)
            parsed_extras.append(s)
            if len(parsed_extras) >= MAX_EXTRA_SYMBOLS:
                break
    engine = get_screener_engine()
    return await run_screener_scan(
        asset_class=market,
        timeframe=timeframe,
        limit=limit,
        extra_symbols=parsed_extras or None,
        engine=engine,
    )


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


@telegram_router.get("/history")
async def screener_telegram_history(
    request: Request,
    limit: int = Query(50, ge=1, le=50),
) -> Dict[str, Any]:
    """Return delivered Telegram signal history and active positions (no secrets)."""
    _rate_limit(request)
    payload = get_telegram_dispatcher().get_history(limit=limit)
    payload["bg_scanner"] = get_bg_scanner().get_public_status()
    return payload


@telegram_router.get("/status")
async def screener_telegram_status(
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    """Admin-only Telegram dispatcher status (never exposes bot token or chat IDs)."""
    payload = get_telegram_dispatcher().get_status()
    payload["bg_scanner"] = get_bg_scanner().get_status()
    return payload


@telegram_router.post("/test")
async def screener_telegram_test(
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    """Admin-only connectivity check sending one test message via Telegram Bot API."""
    return await get_telegram_dispatcher().send_test_message()


@admin_screener_router.post("/reset")
async def screener_admin_reset(
    payload: Optional[AdminResetRequest] = Body(default=None),
    _admin: Dict[str, Any] = Depends(require_admin),
) -> Dict[str, Any]:
    """Admin-only explicit clean reset for active Telegram signals, transitions, and Learned IC Weights."""
    opts = payload if payload is not None else AdminResetRequest()
    dispatcher = get_telegram_dispatcher()
    engine = get_screener_engine()

    telegram_positions = 0
    reset_epoch = dispatcher.get_history(limit=1)["reset_epoch"]
    if opts.reset_telegram:
        tg_res = dispatcher.reset_state()
        telegram_positions = int(tg_res["telegram_positions"])
        reset_epoch = str(tg_res["reset_epoch"])

    oos_rows_deleted = 0
    ic_weights_reset = False
    if opts.reset_ic_weights or opts.reset_transitions:
        eng_res = await engine.reset_engine_state(
            reset_ic_weights=opts.reset_ic_weights,
            reset_transitions=opts.reset_transitions,
        )
        oos_rows_deleted = int(eng_res["oos_rows_deleted"])
        ic_weights_reset = bool(eng_res["ic_weights_reset"])

    telegram_notified = False
    if opts.notify_telegram:
        telegram_notified = await dispatcher.send_reset_divider()

    return {
        "ok": True,
        "reset_epoch": reset_epoch,
        "cleared": {
            "telegram_positions": telegram_positions,
            "oos_rows_deleted": oos_rows_deleted,
            "ic_weights_reset": ic_weights_reset,
            "telegram_notified": telegram_notified,
        },
    }
