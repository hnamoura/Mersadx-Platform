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


def test_default_bg_scanner_interval_180_and_price_tick_45(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("SCREENER_BG_SCAN_INTERVAL_SEC", raising=False)
    monkeypatch.delenv("SCREENER_BG_PRICE_TICK_SEC", raising=False)
    cfg = load_bg_scanner_config()
    assert cfg["interval_sec"] == 180
    assert cfg["price_tick_sec"] == 45

    monkeypatch.setenv("SCREENER_BG_PRICE_TICK_SEC", "5")
    assert load_bg_scanner_config()["price_tick_sec"] == 15  # clamped >= 15s


@pytest.mark.asyncio
async def test_interactive_priority_gate_yields_and_bounds_wait():
    from interactive_priority import (
        begin_chart_request,
        end_chart_request,
        interactive_chart_request,
        is_chart_request_active,
        reset_interactive_priority_for_tests,
        yield_to_interactive_chart,
    )

    reset_interactive_priority_for_tests()
    try:
        # Idle -> immediate False (zero wait)
        assert is_chart_request_active() is False
        assert await yield_to_interactive_chart(max_wait_sec=1.0) is False

        # Active -> yields until chart request finishes
        resumed = asyncio.Event()
        events: List[str] = []

        async def bg_worker():
            events.append("bg_wait")
            waited = await yield_to_interactive_chart(max_wait_sec=2.0)
            events.append(f"bg_resume:{waited}")
            resumed.set()

        async with interactive_chart_request():
            assert is_chart_request_active() is True
            task = asyncio.create_task(bg_worker())
            await asyncio.sleep(0.05)
            assert not resumed.is_set()
            events.append("chart_done")

        await asyncio.wait_for(resumed.wait(), timeout=1.0)
        await task
        assert events == ["bg_wait", "chart_done", "bg_resume:True"]
        assert is_chart_request_active() is False

        # Bounded max_wait_sec prevents deadlock if a request stalls
        begin_chart_request()
        t0 = time.perf_counter()
        waited = await yield_to_interactive_chart(max_wait_sec=0.06)
        elapsed = time.perf_counter() - t0
        end_chart_request()
        assert waited is True
        assert 0.04 <= elapsed < 0.5
    finally:
        reset_interactive_priority_for_tests()


@pytest.mark.asyncio
async def test_bg_scanner_price_tick_skips_when_empty_and_checks_single_bulk_call(
    monkeypatch: pytest.MonkeyPatch,
):
    bulk_calls = {"n": 0}
    full_scan_calls = {"n": 0}
    monkeypatch.setenv("TELEGRAM_BOT_TOKEN", "123:TEST_TICK_TOK")
    monkeypatch.setenv("TELEGRAM_CHAT_ID", "-100999")
    monkeypatch.setenv("TELEGRAM_ALERTS_ENABLED", "true")
    monkeypatch.setenv("TELEGRAM_ALERT_EXITS", "true")

    def tg_handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 55}})

    class _MockBulkCollector:
        async def fetch_tier1_bulk(self, force_refresh: bool = False):
            bulk_calls["n"] += 1
            return (
                {
                    "BTCUSDT": {
                        "symbol": "BTCUSDT",
                        "mark_price": 80000.0,  # hits ATR stop for 90000 entry
                        "last_price": 80000.0,
                        "price_source": "bybit_perp",
                    }
                },
                "bybit",
            )

    async def fake_full_scan(**_kwargs: Any) -> Dict[str, Any]:
        full_scan_calls["n"] += 1
        return {"coins": []}

    async with httpx.AsyncClient(transport=httpx.MockTransport(tg_handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        scanner = ScreenerBackgroundScanner(
            scan_fn=fake_full_scan,
            enabled=True,
            interval_sec=180,
            price_tick_sec=45,
            collector=_MockBulkCollector(),
            dispatcher=dispatcher,
            allow_in_pytest=True,
        )

        # 1. No active positions -> ZERO outbound bulk calls
        assert await scanner.run_price_tick() == 0
        assert bulk_calls["n"] == 0
        assert scanner.get_status()["price_ticks_skipped_empty"] == 1

        # 2. Seed an active position (warmup scan + entry scan using current epoch so TTL prune keeps it)
        base_now = time.time()
        dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=base_now - 120.0)
        btc = {
            "symbol": "BTCUSDT",
            "price": 90000.0,
            "price_source": "bybit_perp",
            "atr": 1000.0,
            "signal_state": {
                "transition": "entered",
                "is_actionable": True,
                "direction": "long",
                "entry_price": 90000.0,
                "dominant_regime": "trend",
                "smoothed_ev": 0.45,
                "smoothed_ev_lcb": 0.12,
            },
            "setup_ranking": {
                "setup_rank": 1,
                "setup_score": 88.0,
                "chop_tier": 0,
                "ignition_status": "igniting",
                "confluence_tier": "full_confluence",
            },
        }
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[btc], now_epoch=base_now - 60.0) == 1
        await dispatcher.flush()
        assert dispatcher.has_active_positions() is True

        # 3. Lightweight price tick fires ATR stop using 1 bulk call and ZERO full scans!
        exits = await scanner.run_price_tick()
        await dispatcher.flush()
        assert exits == 1
        assert bulk_calls["n"] == 1
        assert full_scan_calls["n"] == 0
        assert dispatcher.has_active_positions() is False
        st = scanner.get_status()
        assert st["price_ticks_completed"] == 1
        assert st["last_price_tick_exits"] == 1
        await dispatcher.close()


@pytest.mark.asyncio
async def test_chart_fast_lane_ttl_failover_and_stale_fallback(monkeypatch: pytest.MonkeyPatch):
    import crypto_providers as cp

    assert cp.chart_kline_cache_ttl("1m") == 10.0
    assert cp.chart_kline_cache_ttl("5m") == 10.0
    assert cp.chart_kline_cache_ttl("15m") == 25.0
    assert cp.chart_kline_cache_ttl("1h") == 25.0
    assert cp.chart_kline_cache_ttl("4h") == 60.0
    assert cp.chart_kline_cache_ttl("1d") == 60.0

    cp.clear_chart_caches()
    cp._BINANCE_VISION_BLOCKED_UNTIL = 0.0
    mem_cache: Dict[str, Any] = {}
    ttls_seen: Dict[str, float] = {}

    def cget(k: str):
        return mem_cache.get(k)

    def cset(k: str, v: Any, ttl: float):
        mem_cache[k] = v
        ttls_seen[k] = ttl

    # Phase 1: Binance returns 429 -> fast failover to Bybit!
    mode = {"fail_all": False}

    def handler(request: httpx.Request) -> httpx.Response:
        if mode["fail_all"]:
            return httpx.Response(429, text="rate limited")
        host = request.url.host
        if "data-api.binance.vision" in host:
            return httpx.Response(429, text="rate limited")
        if "api.bybit.com" in host:
            return httpx.Response(
                200,
                json={
                    "retCode": 0,
                    "result": {
                        "list": [
                            ["1700003600000", "101", "103", "100", "102", "50"],
                            ["1700000000000", "100", "102", "99", "101", "40"],
                        ]
                    },
                },
            )
        return httpx.Response(500, text="unexpected")

    real_async_client = httpx.AsyncClient

    class _MockAsyncClient(real_async_client):
        def __init__(self, *args, **kwargs):
            kwargs["transport"] = httpx.MockTransport(handler)
            super().__init__(*args, **kwargs)

    monkeypatch.setattr(cp.httpx, "AsyncClient", _MockAsyncClient)
    try:
        res = await cp.fetch_keyless_crypto_ohlcv("BTCUSDT", "1h", cget, cset)
        assert res is not None
        assert res["source"] == "bybit_spot"
        assert len(res["candles"]) == 2
        assert ttls_seen["kcrypto_ohlcv:AUTO:BTCUSDT:1h:0"] == 25.0

        # Phase 2: Fresh cache expires and ALL exchanges return 429 -> serves stale candles cleanly!
        mem_cache.clear()
        mode["fail_all"] = True
        stale_res = await cp.fetch_keyless_crypto_ohlcv("BTCUSDT", "1h", cget, cset)
        assert stale_res is not None
        assert stale_res.get("stale") is True
        assert len(stale_res["candles"]) == 2
    finally:
        cp.clear_chart_caches()
        cp._BINANCE_VISION_BLOCKED_UNTIL = 0.0

    # /health stays fast and 200
    tc = TestClient(api_main.app)
    hr = tc.get("/health")
    assert hr.status_code == 200
    assert hr.json()["status"] == "ok"
