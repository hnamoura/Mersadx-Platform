"""Tests for the 24/7 autonomous background screener scanner loop and single-flight caching."""

from __future__ import annotations

import asyncio
import math
import time
from typing import Any, Dict, List

import httpx
import pytest
from fastapi.testclient import TestClient

import main as api_main
import admin as admin_mod
import screener_router
from screener_bg_scanner import (
    ScreenerBackgroundScanner,
    load_bg_scanner_config,
    parse_scan_targets,
)
from screener_intelligence import AdaptiveScreenerEngine, run_screener_scan
from screener_storage import ScreenerStorage
from screener_telegram import TelegramDispatcher


def _make_bars(n: int = 60, seed_val: float = 100.0) -> List[Dict[str, float]]:
    base_ts = int(time.time() * 1000) - n * 3_600_000
    bars: List[Dict[str, float]] = []
    px = seed_val
    for i in range(n):
        step = math.sin(i * 0.45) * 0.008 + 0.001
        o = px
        c = max(0.1, o * (1.0 + step))
        h = max(o, c) * 1.005
        lo = min(o, c) * 0.995
        bars.append(
            {
                "timestamp": float(base_ts + i * 3_600_000),
                "open": o,
                "high": h,
                "low": lo,
                "close": c,
                "volume": 1000.0 + i * 15.0,
            }
        )
        px = c
    return bars


def test_config_defaults_clamping_and_target_parsing(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("SCREENER_BG_SCAN_ENABLED", raising=False)
    monkeypatch.setenv("SCREENER_BG_SCAN_INTERVAL_SEC", "5")
    monkeypatch.setenv("SCREENER_BG_SCAN_STARTUP_DELAY_SEC", "-3")
    monkeypatch.setenv("SCREENER_BG_SCAN_TARGETS", "crypto:1h, crypto:4h, bad:99m, CRYPTO:1H, us:1d")

    cfg = load_bg_scanner_config()
    assert cfg["enabled"] is True
    assert cfg["interval_sec"] == 30  # clamped >= 30s
    assert cfg["startup_delay_sec"] == 0
    assert cfg["targets"] == [("crypto", "1h"), ("crypto", "4h"), ("us", "1d")]
    assert parse_scan_targets("invalid:nope") == [("crypto", "1h")]
    assert parse_scan_targets("") == [("crypto", "1h")]


@pytest.mark.asyncio
async def test_bg_scanner_disabled_by_default_under_pytest():
    scanner = ScreenerBackgroundScanner()
    started = scanner.start()
    assert started is False
    assert scanner.is_running is False
    status = scanner.get_status()
    assert status["enabled"] is False
    assert status["is_running"] is False
    await scanner.stop()


@pytest.mark.asyncio
async def test_bg_scanner_runs_targets_sequentially_and_updates_telemetry():
    events: List[str] = []

    async def fake_scan(*, asset_class: str, timeframe: str, limit: int = 500) -> Dict[str, Any]:
        assert limit == 500
        events.append(f"start:{asset_class}:{timeframe}")
        await asyncio.sleep(0.01)
        events.append(f"end:{asset_class}:{timeframe}")
        return {"coins": []}

    scanner = ScreenerBackgroundScanner(
        scan_fn=fake_scan,
        enabled=True,
        interval_sec=0.05,
        startup_delay_sec=0.0,
        targets=[("crypto", "1h"), ("crypto", "4h")],
        cycle_timeout_sec=2.0,
        allow_in_pytest=True,
    )
    ok = await scanner.run_cycle()
    assert ok is True
    assert events == [
        "start:crypto:1h",
        "end:crypto:1h",
        "start:crypto:4h",
        "end:crypto:4h",
    ]
    st = scanner.get_status()
    assert st["cycles_completed"] == 1
    assert st["consecutive_errors"] == 0
    assert st["last_cycle_started_at"] is not None
    assert st["last_success_at"] is not None
    assert st["last_duration_ms"] is not None and st["last_duration_ms"] >= 0.0
    assert st["last_error"] is None
    assert st["targets"] == ["crypto:1h", "crypto:4h"]


@pytest.mark.asyncio
async def test_bg_scanner_crash_resilience_and_timeout_recovery():
    attempt = {"n": 0}

    async def flaky_scan(*, asset_class: str, timeframe: str, limit: int = 500) -> Dict[str, Any]:
        attempt["n"] += 1
        if attempt["n"] == 1:
            raise RuntimeError("exchange socket reset")
        if attempt["n"] == 2:
            await asyncio.sleep(1.0)
        return {"coins": []}

    scanner = ScreenerBackgroundScanner(
        scan_fn=flaky_scan,
        enabled=True,
        interval_sec=0.05,
        startup_delay_sec=0.0,
        targets=[("crypto", "1h")],
        cycle_timeout_sec=0.08,
        allow_in_pytest=True,
    )

    # Cycle 1 raises RuntimeError
    assert await scanner.run_cycle() is False
    st1 = scanner.get_status()
    assert st1["cycles_completed"] == 0
    assert st1["consecutive_errors"] == 1
    assert st1["last_error"] and "exchange socket reset" in st1["last_error"]

    # Cycle 2 times out cleanly
    assert await scanner.run_cycle() is False
    st2 = scanner.get_status()
    assert st2["cycles_completed"] == 0
    assert st2["consecutive_errors"] == 2
    assert st2["last_error"] and "CycleTimeoutError" in st2["last_error"]

    # Cycle 3 succeeds and resets consecutive_errors -> 0 and clears last_error
    assert await scanner.run_cycle() is True
    st3 = scanner.get_status()
    assert st3["cycles_completed"] == 1
    assert st3["consecutive_errors"] == 0
    assert st3["last_error"] is None
    assert st3["last_success_at"] is not None


@pytest.mark.asyncio
async def test_bg_scanner_clean_shutdown_no_leaked_tasks():
    calls = {"n": 0}
    first_done = asyncio.Event()

    async def fast_scan(**_kwargs: Any) -> Dict[str, Any]:
        calls["n"] += 1
        first_done.set()
        return {"coins": []}

    scanner = ScreenerBackgroundScanner(
        scan_fn=fast_scan,
        enabled=True,
        interval_sec=60.0,
        startup_delay_sec=0.0,
        targets=[("crypto", "1h")],
        allow_in_pytest=True,
    )
    assert scanner.start() is True
    assert scanner.is_running is True
    await asyncio.wait_for(first_done.wait(), timeout=2.0)
    await asyncio.sleep(0.02)
    assert scanner.get_status()["cycles_completed"] >= 1

    await scanner.stop()
    assert scanner.is_running is False
    assert all(
        t.get_name() != "screener-bg-scanner" or t.done()
        for t in asyncio.all_tasks()
    )


@pytest.mark.asyncio
async def test_single_flight_shared_scan_prevents_duplicate_overlapping_fetches():
    active = {"count": 0, "max_active": 0, "fetches": 0}

    class _SlowCollector:
        async def fetch_tier1_bulk(self, force_refresh: bool = False):
            active["count"] += 1
            active["fetches"] += 1
            active["max_active"] = max(active["max_active"], active["count"])
            try:
                await asyncio.sleep(0.08)
                return (
                    {
                        "BTCUSDT": {
                            "symbol": "BTCUSDT",
                            "mark_price": 90000.0,
                            "index_price": 90000.0,
                            "perp_volume_24h_usd": 1_000_000_000.0,
                            "open_interest_usd": 500_000_000.0,
                            "exchange_source": "bybit",
                            "positioning_tier": "bulk_only",
                        }
                    },
                    "bybit",
                )
            finally:
                active["count"] -= 1

        def merge_cached_tier2(self, _sym: str, row: Dict[str, Any]) -> Dict[str, Any]:
            return row

        async def enrich_batch_tier2(self, _syms, bulk_map, **_kwargs):
            return bulk_map

        def get_exchange_health(self):
            return {"bybit": {"status": "ok"}}

    engine = AdaptiveScreenerEngine(
        collector=_SlowCollector(),  # type: ignore[arg-type]
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    engine.store_bars_in_cache("BTCUSDT", _make_bars())

    # Fire 3 concurrent callers for the same (crypto, 1h) target
    r1, r2, r3 = await asyncio.gather(
        run_screener_scan(asset_class="crypto", timeframe="1h", limit=500, engine=engine),
        run_screener_scan(asset_class="crypto", timeframe="1h", limit=500, engine=engine),
        run_screener_scan(asset_class="crypto", timeframe="1h", limit=500, engine=engine),
    )

    assert active["fetches"] == 1
    assert active["max_active"] == 1
    assert r1["updated_at"] == r2["updated_at"] == r3["updated_at"]
    assert len(r1["coins"]) == 1


@pytest.mark.asyncio
async def test_reset_during_in_flight_scan_does_not_resurrect_pre_reset_state():
    entered_fetch = asyncio.Event()
    allow_fetch_finish = asyncio.Event()

    class _PausedCollector:
        async def fetch_tier1_bulk(self, force_refresh: bool = False):
            entered_fetch.set()
            await allow_fetch_finish.wait()
            return (
                {
                    "BTCUSDT": {
                        "symbol": "BTCUSDT",
                        "mark_price": 90000.0,
                        "index_price": 90000.0,
                        "perp_volume_24h_usd": 1_000_000_000.0,
                        "open_interest_usd": 500_000_000.0,
                        "exchange_source": "bybit",
                        "positioning_tier": "bulk_only",
                    }
                },
                "bybit",
            )

        def merge_cached_tier2(self, _sym: str, row: Dict[str, Any]) -> Dict[str, Any]:
            return row

        async def enrich_batch_tier2(self, _syms, bulk_map, **_kwargs):
            return bulk_map

        def get_exchange_health(self):
            return {"bybit": {"status": "ok"}}

    engine = AdaptiveScreenerEngine(
        collector=_PausedCollector(),  # type: ignore[arg-type]
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    engine.store_bars_in_cache("BTCUSDT", _make_bars())
    engine._prev_state[("crypto", "1h", "BTCUSDT")] = {"direction": "long"}

    scan_task = asyncio.create_task(
        run_screener_scan(asset_class="crypto", timeframe="1h", limit=500, engine=engine)
    )
    await asyncio.wait_for(entered_fetch.wait(), timeout=2.0)

    # Admin reset runs while scan is suspended mid-flight
    await engine.reset_engine_state(reset_ic_weights=True, reset_transitions=True)
    allow_fetch_finish.set()
    await scan_task

    # Stale pre-reset scan must NOT have written back to _scan_cache or _last_actionable_symbols
    assert "crypto:1h:500" not in engine._scan_cache
    assert "crypto:1h" not in engine._scan_cache
    assert "crypto:1h" not in engine._stale_scan_cache
    assert engine._prev_state == {}


def test_bg_scanner_telemetry_exposed_in_status_and_history_without_secrets(
    monkeypatch: pytest.MonkeyPatch,
):
    secret_token = "111222:BG_SCAN_SECRET_TOKEN"
    secret_chat = "-100123123123"
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", secret_token)
    monkeypatch.setenv("TELEGRAM_CHAT_ID", secret_chat)

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 1}})

    client_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    fake_dispatcher = TelegramDispatcher(http_client=client_http, allow_in_pytest=True, min_interval_sec=0.0)
    fake_bg = ScreenerBackgroundScanner(
        enabled=True,
        interval_sec=60,
        targets=[("crypto", "1h"), ("crypto", "4h")],
        allow_in_pytest=True,
    )
    fake_bg._cycles_completed = 3
    fake_bg._last_success_at = "2026-12-26T02:30:00+00:00"
    fake_bg._last_duration_ms = 142.5

    monkeypatch.setattr(screener_router, "get_telegram_dispatcher", lambda: fake_dispatcher)
    monkeypatch.setattr(screener_router, "get_bg_scanner", lambda: fake_bg)

    tc = TestClient(api_main.app)

    # Public read-only history endpoint returns safe subset
    r_hist = tc.get("/api/screener/telegram/history?limit=10")
    assert r_hist.status_code == 200
    assert secret_token not in r_hist.text
    assert secret_chat not in r_hist.text
    hist_bg = r_hist.json()["bg_scanner"]
    assert set(hist_bg.keys()) == {"is_running", "last_success_at", "interval_sec", "targets"}
    assert hist_bg["interval_sec"] == 60
    assert hist_bg["targets"] == ["crypto:1h", "crypto:4h"]
    assert hist_bg["last_success_at"] == "2026-12-26T02:30:00+00:00"

    # Admin status endpoint returns full telemetry
    api_main.app.dependency_overrides[admin_mod.require_admin] = lambda: {"sub": "admin-test-id"}
    try:
        r_status = tc.get("/api/screener/telegram/status")
        assert r_status.status_code == 200
        assert secret_token not in r_status.text
        assert secret_chat not in r_status.text
        bg = r_status.json()["bg_scanner"]
        for key in (
            "enabled",
            "is_running",
            "targets",
            "interval_sec",
            "cycles_completed",
            "consecutive_errors",
            "last_cycle_started_at",
            "last_success_at",
            "last_duration_ms",
            "last_error",
        ):
            assert key in bg
        assert bg["cycles_completed"] == 3
        assert bg["last_duration_ms"] == 142.5
    finally:
        api_main.app.dependency_overrides.pop(admin_mod.require_admin, None)


@pytest.mark.asyncio
async def test_http_cache_hit_and_stale_while_revalidate_never_blocks_on_bg_lock():
    entered_refresh = asyncio.Event()
    allow_refresh_finish = asyncio.Event()
    fetch_count = {"n": 0}

    class _ControlledCollector:
        async def fetch_tier1_bulk(self, force_refresh: bool = False):
            fetch_count["n"] += 1
            if fetch_count["n"] == 2:
                entered_refresh.set()
                await allow_refresh_finish.wait()
            return (
                {
                    "BTCUSDT": {
                        "symbol": "BTCUSDT",
                        "mark_price": 90000.0 + fetch_count["n"] * 100.0,
                        "index_price": 90000.0,
                        "perp_volume_24h_usd": 1_000_000_000.0,
                        "open_interest_usd": 500_000_000.0,
                        "exchange_source": "bybit",
                        "price_source": "bybit_perp",
                        "positioning_tier": "bulk_only",
                    },
                    "ETHUSDT": {
                        "symbol": "ETHUSDT",
                        "mark_price": 3200.0,
                        "index_price": 3200.0,
                        "perp_volume_24h_usd": 800_000_000.0,
                        "open_interest_usd": 300_000_000.0,
                        "exchange_source": "bybit",
                        "price_source": "bybit_perp",
                        "positioning_tier": "bulk_only",
                    },
                    "SOLUSDT": {
                        "symbol": "SOLUSDT",
                        "mark_price": 180.0,
                        "index_price": 180.0,
                        "perp_volume_24h_usd": 500_000_000.0,
                        "open_interest_usd": 200_000_000.0,
                        "exchange_source": "bybit",
                        "price_source": "bybit_perp",
                        "positioning_tier": "bulk_only",
                    },
                },
                "bybit",
            )

        def merge_cached_tier2(self, _sym: str, row: Dict[str, Any]) -> Dict[str, Any]:
            return row

        async def enrich_batch_tier2(self, _syms, bulk_map, **_kwargs):
            return bulk_map

        def get_exchange_health(self):
            return {"bybit": {"status": "ok"}}

    engine = AdaptiveScreenerEngine(
        collector=_ControlledCollector(),  # type: ignore[arg-type]
        storage=ScreenerStorage(supabase_url="", service_role_key=""),
    )
    for sym, px in (("BTCUSDT", 90000.0), ("ETHUSDT", 3200.0), ("SOLUSDT", 180.0)):
        engine.store_bars_in_cache(sym, _make_bars(seed_val=px))

    # 1. Background scanner builds full snapshot (limit=500)
    bg_res = await run_screener_scan(
        asset_class="crypto", timeframe="1h", limit=500, allow_stale=False, engine=engine
    )
    assert len(bg_res["coins"]) == 3
    assert bg_res["coins"][0]["price_source"] == "bybit_perp"
    assert fetch_count["n"] == 1

    # 2. HTTP request with DIFFERENT limit (2) AND watchlist extra_symbols hits the exact cached snapshot
    http_res = await run_screener_scan(
        asset_class="crypto",
        timeframe="1h",
        limit=2,
        extra_symbols=["BTCUSDT"],
        force_refresh=False,
        engine=engine,
    )
    assert fetch_count["n"] == 1
    assert len(http_res["coins"]) == 2
    assert http_res["updated_at"] == bg_res["updated_at"]

    # 3. Expire fresh TTL while keeping stale snapshot valid, then start a slow background refresh holding the lock
    fresh_ts, fresh_payload = engine._scan_cache["crypto:1h"]
    engine._scan_cache["crypto:1h"] = (time.monotonic() - 1.0, fresh_payload)
    assert fresh_ts > 0

    bg_task = asyncio.create_task(
        run_screener_scan(asset_class="crypto", timeframe="1h", limit=500, allow_stale=False, engine=engine)
    )
    await asyncio.wait_for(entered_refresh.wait(), timeout=2.0)

    # HTTP request arrives WHILE background scan holds the lock -> MUST return stale snapshot immediately!
    t0 = time.perf_counter()
    stale_http = await asyncio.wait_for(
        run_screener_scan(
            asset_class="crypto",
            timeframe="1h",
            limit=2,
            extra_symbols=["ETHUSDT"],
            force_refresh=False,
            engine=engine,
        ),
        timeout=0.5,
    )
    elapsed_ms = (time.perf_counter() - t0) * 1000.0
    assert elapsed_ms < 250.0
    assert len(stale_http["coins"]) == 2
    assert stale_http["updated_at"] == bg_res["updated_at"]

    allow_refresh_finish.set()
    refreshed = await bg_task
    assert refreshed["updated_at"] != bg_res["updated_at"]
    assert fetch_count["n"] == 2
