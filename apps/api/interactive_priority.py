"""Interactive priority gate isolating chart HTTP fast lane from background screener load.

When an interactive chart kline/candle request is in flight, background screener
harvesters briefly yield (bounded by ``max_wait_sec`` so they can never deadlock)
before launching their next outbound HTTP batch.
"""

from __future__ import annotations

import asyncio
import logging
import threading
import weakref
from contextlib import asynccontextmanager
from typing import AsyncIterator

logger = logging.getLogger("mersadx.interactive_priority")

_lock = threading.Lock()
_active_chart_requests: int = 0
_idle_events: "weakref.WeakKeyDictionary[asyncio.AbstractEventLoop, asyncio.Event]" = (
    weakref.WeakKeyDictionary()
)


def _get_idle_event_for_loop(loop: asyncio.AbstractEventLoop) -> asyncio.Event:
    ev = _idle_events.get(loop)
    if ev is None:
        ev = asyncio.Event()
        with _lock:
            if _active_chart_requests <= 0:
                ev.set()
            else:
                ev.clear()
        _idle_events[loop] = ev
    return ev


def _sync_events_locked() -> None:
    is_idle = _active_chart_requests <= 0
    for loop, ev in list(_idle_events.items()):
        if loop.is_closed():
            continue
        try:
            running = None
            try:
                running = asyncio.get_running_loop()
            except RuntimeError:
                pass
            if running is loop:
                if is_idle:
                    ev.set()
                else:
                    ev.clear()
            else:
                loop.call_soon_threadsafe(ev.set if is_idle else ev.clear)
        except RuntimeError:
            continue


def get_active_chart_requests() -> int:
    with _lock:
        return _active_chart_requests


def is_chart_request_active() -> bool:
    with _lock:
        return _active_chart_requests > 0


def begin_chart_request() -> int:
    """Increment active interactive chart request count and pause background harvesters."""
    global _active_chart_requests
    with _lock:
        _active_chart_requests += 1
        cur = _active_chart_requests
        _sync_events_locked()
    return cur


def end_chart_request() -> int:
    """Decrement active interactive chart request count and resume waiters when idle."""
    global _active_chart_requests
    with _lock:
        if _active_chart_requests > 0:
            _active_chart_requests -= 1
        cur = _active_chart_requests
        _sync_events_locked()
    return cur


@asynccontextmanager
async def interactive_chart_request() -> AsyncIterator[None]:
    """Async context manager marking an interactive chart HTTP request as in flight."""
    begin_chart_request()
    try:
        yield
    finally:
        end_chart_request()


async def yield_to_interactive_chart(max_wait_sec: float = 3.0) -> bool:
    """Yield briefly if an interactive chart request is in flight.

    Bounded by ``max_wait_sec`` so background screener loops can never deadlock
    even if an interactive upstream request stalls.

    Returns ``True`` if the caller actually waited for an active chart request.
    """
    if not is_chart_request_active():
        return False

    try:
        loop = asyncio.get_running_loop()
    except RuntimeError:
        return False

    wait_cap = max(0.0, float(max_wait_sec))
    ev = _get_idle_event_for_loop(loop)
    # Re-check under lock right before waiting to avoid missed wakeup
    with _lock:
        if _active_chart_requests <= 0:
            ev.set()
            return False
        ev.clear()

    if wait_cap <= 0.0:
        await asyncio.sleep(0)
        return True

    try:
        await asyncio.wait_for(ev.wait(), timeout=wait_cap)
    except asyncio.TimeoutError:
        logger.debug("Interactive priority gate hit %.2fs max wait; resuming background work", wait_cap)
    return True


def reset_interactive_priority_for_tests() -> None:
    """Reset counter and signal all events idle (intended for unit test cleanup)."""
    global _active_chart_requests
    with _lock:
        _active_chart_requests = 0
        _sync_events_locked()
