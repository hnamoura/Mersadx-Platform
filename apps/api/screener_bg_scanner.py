"""24/7 autonomous FastAPI background screener scanner loop.

Runs sequentially over configured ``asset_class:timeframe`` targets using the
shared single-flight ``run_screener_scan`` orchestrator so both HTTP callers and
background ticks share the exact same cache, OOS snapshot writer, transition
tracker, and Telegram dispatcher.
"""

from __future__ import annotations

import asyncio
import logging
import os
import time
from datetime import datetime, timezone
from typing import Any, Awaitable, Callable, Dict, List, Optional, Sequence, Tuple

from screener_intelligence import TIMEFRAME_SECONDS, run_screener_scan

logger = logging.getLogger("mersadx.screener.bg_scanner")

_ALLOWED_MARKETS = frozenset({"crypto", "forex", "us", "metals", "indices", "egx", "tadawul"})
_DEFAULT_INTERVAL_SEC = 60
_MIN_INTERVAL_SEC = 30
_DEFAULT_STARTUP_DELAY_SEC = 10
_DEFAULT_CYCLE_TIMEOUT_SEC = 120.0
_DEFAULT_TARGETS_RAW = "crypto:1h"
_MAX_ERROR_LEN = 300

ScanFn = Callable[..., Awaitable[Dict[str, Any]]]


def _parse_bool(raw: Optional[str], default: bool) -> bool:
    if raw is None:
        return default
    val = raw.strip().lower()
    if not val:
        return default
    if val in ("1", "true", "yes", "on"):
        return True
    if val in ("0", "false", "no", "off"):
        return False
    return default


def _parse_int(raw: Optional[str], default: int, minimum: int = 0) -> int:
    if raw is None or not raw.strip():
        return default
    try:
        return max(minimum, int(raw.strip()))
    except (TypeError, ValueError):
        return default


def _parse_float(raw: Optional[str], default: float, minimum: float = 1.0) -> float:
    if raw is None or not raw.strip():
        return default
    try:
        val = float(raw.strip())
    except (TypeError, ValueError):
        return default
    return max(minimum, val) if val == val else default


def parse_scan_targets(raw: Optional[str]) -> List[Tuple[str, str]]:
    """Parse comma-separated ``asset_class:timeframe`` pairs, falling back to ``crypto:1h``."""
    text = (raw or "").strip()
    if not text:
        return [("crypto", "1h")]
    out: List[Tuple[str, str]] = []
    seen: set[Tuple[str, str]] = set()
    for part in text.split(","):
        item = part.strip().lower()
        if not item:
            continue
        if ":" in item:
            market_s, tf_s = item.split(":", 1)
        else:
            market_s, tf_s = item, "1h"
        market_s = market_s.strip()
        tf_s = tf_s.strip()
        if market_s not in _ALLOWED_MARKETS or tf_s not in TIMEFRAME_SECONDS:
            logger.warning("Ignoring invalid SCREENER_BG_SCAN_TARGETS entry: %r", part.strip())
            continue
        pair = (market_s, tf_s)
        if pair not in seen:
            seen.add(pair)
            out.append(pair)
    return out if out else [("crypto", "1h")]


def load_bg_scanner_config() -> Dict[str, Any]:
    enabled = _parse_bool(os.getenv("SCREENER_BG_SCAN_ENABLED"), True)
    interval_sec = _parse_int(
        os.getenv("SCREENER_BG_SCAN_INTERVAL_SEC"),
        _DEFAULT_INTERVAL_SEC,
        minimum=_MIN_INTERVAL_SEC,
    )
    startup_delay_sec = _parse_int(
        os.getenv("SCREENER_BG_SCAN_STARTUP_DELAY_SEC"),
        _DEFAULT_STARTUP_DELAY_SEC,
        minimum=0,
    )
    targets = parse_scan_targets(os.getenv("SCREENER_BG_SCAN_TARGETS", _DEFAULT_TARGETS_RAW))
    cycle_timeout_sec = _parse_float(
        os.getenv("SCREENER_BG_SCAN_TIMEOUT_SEC"),
        _DEFAULT_CYCLE_TIMEOUT_SEC,
        minimum=5.0,
    )
    return {
        "enabled": enabled,
        "interval_sec": interval_sec,
        "startup_delay_sec": startup_delay_sec,
        "targets": targets,
        "cycle_timeout_sec": cycle_timeout_sec,
    }


def _utc_now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _format_error(exc: BaseException) -> str:
    msg = f"{type(exc).__name__}: {exc}" if str(exc) else type(exc).__name__
    return msg[:_MAX_ERROR_LEN]


class ScreenerBackgroundScanner:
    """Lightweight resilient 24/7 loop invoking the shared screener scan orchestrator."""

    def __init__(
        self,
        *,
        scan_fn: Optional[ScanFn] = None,
        enabled: Optional[bool] = None,
        interval_sec: Optional[float] = None,
        startup_delay_sec: Optional[float] = None,
        targets: Optional[Sequence[Tuple[str, str]]] = None,
        cycle_timeout_sec: Optional[float] = None,
        allow_in_pytest: bool = False,
    ) -> None:
        self._scan_fn: ScanFn = scan_fn if scan_fn is not None else run_screener_scan
        self._override_enabled = enabled
        self._override_interval_sec = interval_sec
        self._override_startup_delay_sec = startup_delay_sec
        self._override_targets = list(targets) if targets is not None else None
        self._override_cycle_timeout_sec = cycle_timeout_sec
        self._allow_in_pytest = allow_in_pytest

        self._task: Optional[asyncio.Task[None]] = None
        self._stop_event: Optional[asyncio.Event] = None

        self._cycles_completed: int = 0
        self._consecutive_errors: int = 0
        self._last_cycle_started_at: Optional[str] = None
        self._last_success_at: Optional[str] = None
        self._last_duration_ms: Optional[float] = None
        self._last_error: Optional[str] = None

    def _effective_config(self) -> Dict[str, Any]:
        cfg = load_bg_scanner_config()
        if self._override_enabled is not None:
            cfg["enabled"] = bool(self._override_enabled)
        if self._override_interval_sec is not None:
            cfg["interval_sec"] = max(0.0, float(self._override_interval_sec))
        if self._override_startup_delay_sec is not None:
            cfg["startup_delay_sec"] = max(0.0, float(self._override_startup_delay_sec))
        if self._override_targets is not None:
            cfg["targets"] = list(self._override_targets) or [("crypto", "1h")]
        if self._override_cycle_timeout_sec is not None:
            cfg["cycle_timeout_sec"] = max(0.01, float(self._override_cycle_timeout_sec))
        return cfg

    def _is_enabled(self) -> bool:
        if os.getenv("PYTEST_CURRENT_TEST") and not self._allow_in_pytest:
            return False
        return bool(self._effective_config()["enabled"])

    @property
    def is_running(self) -> bool:
        return bool(self._task is not None and not self._task.done())

    async def run_cycle(self) -> bool:
        """Execute one sequential cycle across all configured targets with a timeout guard."""
        cfg = self._effective_config()
        targets: List[Tuple[str, str]] = cfg["targets"]
        timeout_sec = float(cfg["cycle_timeout_sec"])

        self._last_cycle_started_at = _utc_now_iso()
        t0 = time.perf_counter()
        cycle_errors: List[str] = []

        async def _execute_all_targets() -> None:
            for market, timeframe in targets:
                try:
                    if self._scan_fn is run_screener_scan:
                        await self._scan_fn(
                            asset_class=market,
                            timeframe=timeframe,
                            limit=500,
                            allow_stale=False,
                        )
                    else:
                        await self._scan_fn(
                            asset_class=market,
                            timeframe=timeframe,
                            limit=500,
                        )
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    err = f"{market}:{timeframe} {_format_error(exc)}"
                    cycle_errors.append(err)
                    logger.warning("Background screener scan failed for %s:%s: %s", market, timeframe, err)

        try:
            await asyncio.wait_for(_execute_all_targets(), timeout=timeout_sec)
        except asyncio.CancelledError:
            raise
        except asyncio.TimeoutError:
            cycle_errors.append(f"CycleTimeoutError: exceeded {timeout_sec:.1f}s")
            logger.warning("Background screener cycle timed out after %.1fs", timeout_sec)
        except Exception as exc:
            err = _format_error(exc)
            cycle_errors.append(err)
            logger.warning("Background screener cycle failed: %s", err)
        finally:
            self._last_duration_ms = round((time.perf_counter() - t0) * 1000.0, 2)

        if cycle_errors:
            self._consecutive_errors += 1
            self._last_error = cycle_errors[-1][:_MAX_ERROR_LEN]
            return False

        self._cycles_completed += 1
        self._consecutive_errors = 0
        self._last_success_at = _utc_now_iso()
        self._last_error = None
        return True

    async def _loop(self) -> None:
        stop_ev = self._stop_event
        cfg = self._effective_config()
        startup_delay = float(cfg["startup_delay_sec"])
        if startup_delay > 0.0:
            try:
                if stop_ev is not None:
                    await asyncio.wait_for(stop_ev.wait(), timeout=startup_delay)
                    return
                await asyncio.sleep(startup_delay)
            except asyncio.TimeoutError:
                pass

        while not (stop_ev is not None and stop_ev.is_set()):
            try:
                await self.run_cycle()
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self._consecutive_errors += 1
                self._last_error = _format_error(exc)
                logger.warning("Background screener loop unexpected error: %s", self._last_error)

            interval = float(self._effective_config()["interval_sec"])
            try:
                if stop_ev is not None:
                    await asyncio.wait_for(stop_ev.wait(), timeout=interval)
                else:
                    await asyncio.sleep(interval)
            except asyncio.TimeoutError:
                continue

    def start(self, *, force: bool = False) -> bool:
        """Start the background loop on the running event loop if enabled."""
        if not force and not self._is_enabled():
            logger.info("Background screener scanner disabled (pytest or SCREENER_BG_SCAN_ENABLED=false)")
            return False
        if self.is_running:
            return True
        try:
            asyncio.get_running_loop()
        except RuntimeError:
            logger.warning("Background screener scanner start skipped: no running event loop")
            return False

        self._stop_event = asyncio.Event()
        self._task = asyncio.create_task(self._loop(), name="screener-bg-scanner")
        cfg = self._effective_config()
        logger.info(
            "Background screener scanner started (targets=%s, interval=%ss, delay=%ss)",
            ",".join(f"{m}:{t}" for m, t in cfg["targets"]),
            cfg["interval_sec"],
            cfg["startup_delay_sec"],
        )
        return True

    async def stop(self) -> None:
        """Gracefully cancel and await the background scanner task with zero task leaks."""
        if self._stop_event is not None:
            self._stop_event.set()
        task = self._task
        self._task = None
        if task is not None and not task.done():
            task.cancel()
            try:
                await task
            except asyncio.CancelledError:
                pass
            except Exception:
                pass

    def get_status(self) -> Dict[str, Any]:
        """Full non-secret telemetry snapshot for admin status endpoints."""
        cfg = self._effective_config()
        targets_str = [f"{m}:{t}" for m, t in cfg["targets"]]
        interval_val = cfg["interval_sec"]
        return {
            "enabled": self._is_enabled(),
            "is_running": self.is_running,
            "targets": targets_str,
            "interval_sec": int(interval_val) if float(interval_val).is_integer() else interval_val,
            "cycles_completed": self._cycles_completed,
            "consecutive_errors": self._consecutive_errors,
            "last_cycle_started_at": self._last_cycle_started_at,
            "last_success_at": self._last_success_at,
            "last_duration_ms": self._last_duration_ms,
            "last_error": self._last_error,
        }

    def get_public_status(self) -> Dict[str, Any]:
        """Read-only safe subset exposed on /api/screener/telegram/history for the UI."""
        cfg = self._effective_config()
        interval_val = cfg["interval_sec"]
        return {
            "is_running": self.is_running,
            "last_success_at": self._last_success_at,
            "interval_sec": int(interval_val) if float(interval_val).is_integer() else interval_val,
            "targets": [f"{m}:{t}" for m, t in cfg["targets"]],
        }


_default_bg_scanner: Optional[ScreenerBackgroundScanner] = None


def get_bg_scanner() -> ScreenerBackgroundScanner:
    global _default_bg_scanner
    if _default_bg_scanner is None:
        _default_bg_scanner = ScreenerBackgroundScanner()
    return _default_bg_scanner
