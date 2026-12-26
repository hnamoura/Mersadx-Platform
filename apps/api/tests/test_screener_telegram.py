"""Unit tests for Phase H $0 anti-spam Telegram signal dispatcher."""

from __future__ import annotations

import json
import math
from typing import Any, Dict, List

import httpx
import pytest
from fastapi.testclient import TestClient

import main as api_main
import admin as admin_mod
import screener_router
from screener_telegram import (
    TelegramDispatcher,
    format_exit_alert,
    format_signal_message,
    load_telegram_config,
    qualify_coin_for_alert,
)


def _make_coin(
    symbol: str = "BERAUSDT",
    *,
    transition: str = "entered",
    direction: str = "long",
    is_actionable: bool = True,
    rank: int | None = 1,
    score: float = 82.0,
    chop_tier: int = 0,
    dominant_regime: str = "coil",
    ignition_status: str = "igniting",
    confluence_tier: str = "full_confluence",
    setup_archetype: str = "dip_accumulation",
    derivatives: Dict[str, Any] | None = None,
    mfe: float | None = 1.8,
    mae: float | None = -0.45,
) -> Dict[str, Any]:
    return {
        "symbol": symbol,
        "timeframe": "1h",
        "price": 5.2345,
        "regime_probs": {"coil": 0.41, "trend": 0.30, "chop": 0.14, "squeeze_stress": 0.15},
        "quant": {
            "expected_value_atr": 0.52,
            "ev_lcb": 0.21,
            "expected_mfe_atr": mfe,
            "expected_mae_atr": mae,
        },
        "derivatives": derivatives
        if derivatives is not None
        else {
            "funding_rate": -0.00015,
            "oi_change_4h_pct": 6.4,
            "oi_accel_15m": 1.2,
            "whale_retail_divergence": 0.38,
            "top_positions_ls_ratio": 1.75,
            "global_ls_ratio": 1.20,
        },
        "signal_state": {
            "transition": transition,
            "direction": direction if is_actionable else "neutral",
            "candidate_direction": direction,
            "building_direction": direction if transition == "building" else None,
            "is_actionable": is_actionable,
            "dominant_regime": dominant_regime,
            "entry_price": 5.2345,
            "smoothed_ev": 0.52,
            "smoothed_ev_lcb": 0.21,
            "setup_rank": rank,
            "setup_score": score,
            "ignition_status": ignition_status,
            "confluence_tier": confluence_tier,
            "setup_archetype": setup_archetype,
        },
        "setup_ranking": {
            "direction": direction,
            "setup_rank": rank,
            "setup_score": score,
            "chop_tier": chop_tier,
            "ignition_status": ignition_status,
            "confluence_tier": confluence_tier,
            "setup_archetype": setup_archetype,
        },
        "top_drivers": [
            {"feature": "rvol_log", "raw_value": math.log(2.4), "z_score": 1.5},
        ],
    }


def _configure_env(monkeypatch: pytest.MonkeyPatch, **overrides: str) -> None:
    defaults = {
        "TELEGRAM_BOT_TOKEN": "123456:SECRET_TEST_TOKEN_DO_NOT_LEAK",
        "TELEGRAM_CHAT_ID": "-1001234567890,99887766",
        "TELEGRAM_ALERTS_ENABLED": "true",
        "TELEGRAM_ALERT_TIMEFRAMES": "1h,4h",
        "TELEGRAM_MAX_RANK": "5",
        "TELEGRAM_INCLUDE_IGNITING_BUILDING": "false",
        "TELEGRAM_COOLDOWN_SEC": "2700",
        "TELEGRAM_ALERT_LANG": "both",
        "MERSADX_PUBLIC_URL": "https://mersadx.com",
    }
    defaults.update(overrides)
    for k, v in defaults.items():
        monkeypatch.setenv(k, v)


@pytest.mark.asyncio
async def test_cold_boot_suppression_and_second_scan_dispatch(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100999")
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        coins = [_make_coin("BERAUSDT", rank=1)]

        # Scan 1 (cold-boot warmup) must suppress outbound alerts
        q1 = dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=coins, now_epoch=1000.0)
        assert q1 == 0
        await dispatcher.flush()
        assert len(sent_payloads) == 0

        # Scan 2 dispatches eligible #1 confirmed setup
        q2 = dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=coins, now_epoch=1060.0)
        assert q2 == 1
        await dispatcher.flush()
        assert len(sent_payloads) == 1
        assert sent_payloads[0]["parse_mode"] == "HTML"
        assert "BERAUSDT" in sent_payloads[0]["text"]
        assert "CONFIRMED · NEW" in sent_payloads[0]["text"]
        assert dispatcher.sent_count == 1
        await dispatcher.close()


def test_quality_gating_filters_chop_extended_and_out_of_rank(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_MAX_RANK="5", TELEGRAM_INCLUDE_IGNITING_BUILDING="false")
    cfg = load_telegram_config()

    # Passes: confirmed #1 non-Chop Dip -> Pump
    ok = _make_coin("BTCUSDT", rank=1, chop_tier=0, ignition_status="igniting", setup_archetype="dip_accumulation")
    assert qualify_coin_for_alert(ok, cfg) == (0, 1, "long", "confirmed")

    # Filtered: Chop-dominant (chop_tier == 1)
    chop = _make_coin("CHOPUSDT", rank=1, chop_tier=1, dominant_regime="chop")
    assert qualify_coin_for_alert(chop, cfg) is None

    # Filtered: Extended chased candle
    ext = _make_coin("EXTUSDT", rank=1, ignition_status="extended")
    assert qualify_coin_for_alert(ext, cfg) is None

    # Filtered: Rank > max_rank
    low_rank = _make_coin("RANKUSDT", rank=6)
    assert qualify_coin_for_alert(low_rank, cfg) is None

    # Filtered: Building disabled by default
    bld = _make_coin(
        "BLDUSDT",
        transition="building",
        is_actionable=False,
        rank=1,
        ignition_status="igniting",
        confluence_tier="full_confluence",
    )
    assert qualify_coin_for_alert(bld, cfg) is None

    # When TELEGRAM_INCLUDE_IGNITING_BUILDING=true, only igniting + full_confluence passes
    monkeypatch.setenv("TELEGRAM_INCLUDE_IGNITING_BUILDING", "true")
    cfg_bld = load_telegram_config()
    assert qualify_coin_for_alert(bld, cfg_bld) == (1, 1, "long", "building")

    bld_coiling = _make_coin(
        "COILUSDT",
        transition="building",
        is_actionable=False,
        rank=1,
        ignition_status="coiling",
        confluence_tier="full_confluence",
    )
    assert qualify_coin_for_alert(bld_coiling, cfg_bld) is None

    bld_tech_only = _make_coin(
        "TECHUSDT",
        transition="building",
        is_actionable=False,
        rank=1,
        ignition_status="igniting",
        confluence_tier="tech_only",
    )
    assert qualify_coin_for_alert(bld_tech_only, cfg_bld) is None


@pytest.mark.asyncio
async def test_cooldown_dedup_upgrade_flip_and_per_scan_cap(monkeypatch: pytest.MonkeyPatch):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100111",
        TELEGRAM_INCLUDE_IGNITING_BUILDING="true",
        TELEGRAM_COOLDOWN_SEC="2700",
        TELEGRAM_MAX_RANK="10",
        TELEGRAM_MAX_OPEN_POSITIONS="10",
    )
    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)

        # Warmup scan (suppressed)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Early building alert for SOLUSDT LONG
        sol_bld = _make_coin(
            "SOLUSDT",
            transition="building",
            direction="long",
            is_actionable=False,
            rank=1,
            ignition_status="igniting",
            confluence_tier="full_confluence",
        )
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[sol_bld], now_epoch=1100.0) == 1

        # Duplicate building alert within cooldown is blocked
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[sol_bld], now_epoch=1200.0) == 0
        assert dispatcher.skipped_cooldown_count == 1

        # Upgrade building -> confirmed for same symbol/direction alerts immediately
        sol_conf = _make_coin("SOLUSDT", transition="entered", direction="long", is_actionable=True, rank=1)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[sol_conf], now_epoch=1250.0) == 1

        # Opposite-direction FLIP alerts immediately (with bearish flow & downward skew for Short)
        sol_flip = _make_coin(
            "SOLUSDT",
            transition="flipped",
            direction="short",
            is_actionable=True,
            rank=1,
            mfe=0.45,
            mae=-1.8,
            derivatives={
                "funding_rate": 0.0002,
                "oi_change_4h_pct": 6.4,
                "oi_accel_15m": 1.2,
                "whale_retail_divergence": -0.38,
                "top_positions_ls_ratio": 0.85,
                "global_ls_ratio": 1.25,
            },
        )
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[sol_flip], now_epoch=1300.0) == 1

        # Duplicate confirmed short while already open is hard-blocked under already_open
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[sol_flip], now_epoch=1400.0) == 0
        assert dispatcher.get_status()["drop_reasons"]["already_open"] == 1
        assert dispatcher.skipped_cooldown_count == 1

        # Per-scan cap of 5 sorted by (stage_tier, setup_rank)
        batch = [_make_coin(f"C{i}USDT", rank=i, is_actionable=True, transition="entered") for i in range(1, 9)]
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=batch, now_epoch=1500.0) == 5

        await dispatcher.flush()
        assert len(sent_texts) == 8  # 1 bld + 1 conf + 1 flip + 5 capped batch
        await dispatcher.close()


def test_formatter_omits_missing_fields_and_appends_oos_disclaimer():
    coin = _make_coin(
        "NO_LS<X>",
        derivatives={
            "funding_rate": -0.0001,
            "oi_change_4h_pct": None,
            "oi_accel_15m": 2.15,
            "whale_retail_divergence": None,
            "top_positions_ls_ratio": None,
            "global_ls_ratio": None,
        },
        mfe=float("nan"),
        mae=None,
    )
    text, markup = format_signal_message(
        coin=coin,
        timeframe="1h",
        stage="confirmed",
        direction="long",
        engine_health={"oos_hit_rate": 0.44, "mean_realized_ev_atr": -0.08},
        lang="both",
        public_url="https://mersadx.com",
    )
    assert "None" not in text
    assert "NaN" not in text
    assert "Whale–Retail" not in text
    assert "OI Δ 15m" in text
    assert "NO_LS&lt;X&gt;" in text
    assert "OOS calibration maturing" in text
    assert "MFE" not in text
    assert markup["inline_keyboard"][0][0]["text"] == "📈 Open Chart on MersadX"
    assert markup["inline_keyboard"][0][0]["url"].startswith("https://mersadx.com/chart?symbol=")
    assert markup["inline_keyboard"][0][1]["url"] == "https://mersadx.com/screener"

    # Healthy OOS omits disclaimer
    text_ok, _ = format_signal_message(
        coin=coin,
        timeframe="1h",
        stage="confirmed",
        direction="long",
        engine_health={"oos_hit_rate": 0.58, "mean_realized_ev_atr": 0.22},
        lang="en",
    )
    assert "OOS calibration maturing" not in text_ok
    assert "مؤكد · جديد" not in text_ok


@pytest.mark.asyncio
async def test_graceful_noop_when_token_unset_and_429_retry(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("TELEGRAM_BOT_TOKEN", raising=False)
    monkeypatch.delenv("TELEGRAM_CHAT_ID", raising=False)
    dispatcher = TelegramDispatcher(allow_in_pytest=True, min_interval_sec=0.0)
    assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[_make_coin()]) == 0
    test_res = await dispatcher.send_test_message()
    assert test_res["ok"] is False
    assert test_res["delivered_count"] == 0

    # Verify HTTP 429 Retry-After retry succeeds
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100777")
    attempts = {"n": 0}

    def retry_handler(_request: httpx.Request) -> httpx.Response:
        attempts["n"] += 1
        if attempts["n"] == 1:
            return httpx.Response(429, json={"ok": False, "parameters": {"retry_after": 0.2}})
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 99}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(retry_handler)) as client:
        d2 = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        res = await d2.send_test_message()
        assert attempts["n"] == 2
        assert res == {"ok": True, "delivered_count": 1, "error": None}
        await d2.close()


def test_admin_telegram_status_and_test_endpoints_never_leak_token(monkeypatch: pytest.MonkeyPatch):
    secret_token = "987654:SUPER_SECRET_BOT_TOKEN"
    secret_chat = "-100444555666"
    _configure_env(monkeypatch, TELEGRAM_BOT_TOKEN=secret_token, TELEGRAM_CHAT_ID=secret_chat)

    def handler(_request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 1}})

    client_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    fake_dispatcher = TelegramDispatcher(http_client=client_http, allow_in_pytest=True, min_interval_sec=0.0)
    monkeypatch.setattr(screener_router, "get_telegram_dispatcher", lambda: fake_dispatcher)

    tc = TestClient(api_main.app)

    # Unauthenticated access must fail closed with 401
    assert tc.get("/api/screener/telegram/status").status_code == 401
    assert tc.post("/api/screener/telegram/test").status_code == 401

    api_main.app.dependency_overrides[admin_mod.require_admin] = lambda: {"sub": "admin-test-id"}
    try:
        r_status = tc.get("/api/screener/telegram/status")
        assert r_status.status_code == 200
        body = r_status.json()
        raw_json = r_status.text
        assert secret_token not in raw_json
        assert secret_chat not in raw_json
        assert body["enabled"] is True
        assert body["configured"] is True
        assert body["chat_count"] == 1
        assert body["timeframes"] == ["1h", "4h"]
        assert body["directions"] == ["long", "short"]
        assert body["max_rank"] == 5
        assert body["max_open_positions"] == 5
        assert body["min_confluence"] == "fuel"
        assert body["min_lcb"] == pytest.approx(0.02)
        assert body["include_igniting_building"] is False
        assert body["alert_exits"] is True
        assert body["tracked_positions_count"] == 0
        assert body["cooldown_sec"] == 2700
        assert "sent_count" in body
        assert "skipped_cooldown_count" in body
        assert "last_sent_at" in body
        assert "last_error" in body
        assert "scans_seen" in body
        assert "worker_running" in body
        assert "queue_size" in body
        assert "candidates_seen" in body
        assert "drop_reasons" in body
        assert "last_enqueued_symbols" in body
        assert "reset_epoch" in body
        assert "bg_scanner" in body
        assert set(body["bg_scanner"].keys()) >= {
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
        }
        for reason_key in (
            "cold_boot",
            "timeframe",
            "transition",
            "direction",
            "chop",
            "extended",
            "chasing",
            "low_move_potential",
            "low_rr_skew",
            "no_flow_confirm",
            "crowded_trap",
            "rank",
            "confluence",
            "low_lcb",
            "extreme_funding",
            "already_open",
            "max_open",
            "warming",
            "not_actionable",
            "cooldown",
            "no_loop",
            "disabled",
        ):
            assert reason_key in body["drop_reasons"]

        r_test = tc.post("/api/screener/telegram/test")
        assert r_test.status_code == 200
        assert r_test.json() == {"ok": True, "delivered_count": 1, "error": None}
    finally:
        api_main.app.dependency_overrides.pop(admin_mod.require_admin, None)


@pytest.mark.asyncio
async def test_direction_filter_long_only_suppresses_shorts_and_short_flips(monkeypatch: pytest.MonkeyPatch):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100888",
        TELEGRAM_ALERT_DIRECTIONS="long",
        TELEGRAM_INCLUDE_IGNITING_BUILDING="true",
    )
    cfg = load_telegram_config()
    assert cfg.directions == ("long",)

    # Verify parsing variants (both, csv, short, case-insensitive)
    monkeypatch.setenv("TELEGRAM_ALERT_DIRECTIONS", "SHORT, long")
    assert load_telegram_config().directions == ("short", "long")
    monkeypatch.setenv("TELEGRAM_ALERT_DIRECTIONS", "BOTH")
    assert load_telegram_config().directions == ("long", "short")
    monkeypatch.setenv("TELEGRAM_ALERT_DIRECTIONS", "short")
    assert load_telegram_config().directions == ("short",)
    monkeypatch.setenv("TELEGRAM_ALERT_DIRECTIONS", "long")

    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        # Warmup scan
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=2000.0) == 0

        long_entered = _make_coin("BTCUSDT", transition="entered", direction="long", is_actionable=True, rank=1)
        short_entered = _make_coin("ETHUSDT", transition="entered", direction="short", is_actionable=True, rank=1)
        short_flip = _make_coin("SOLUSDT", transition="flipped", direction="short", is_actionable=True, rank=2)
        short_bld = _make_coin(
            "AVAXUSDT",
            transition="building",
            direction="short",
            is_actionable=False,
            rank=1,
            ignition_status="igniting",
            confluence_tier="full_confluence",
        )

        queued = dispatcher.enqueue_transitions(
            market="crypto",
            timeframe="1h",
            coins=[long_entered, short_entered, short_flip, short_bld],
            now_epoch=2060.0,
        )
        assert queued == 1
        await dispatcher.flush()
        assert len(sent_texts) == 1
        assert "BTCUSDT" in sent_texts[0]
        assert "ETHUSDT" not in sent_texts[0]
        assert "SOLUSDT" not in sent_texts[0]
        assert "AVAXUSDT" not in sent_texts[0]
        await dispatcher.close()


@pytest.mark.asyncio
async def test_tracked_entry_to_exit_and_no_double_fire(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100300", TELEGRAM_ALERT_EXITS="true")
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 100 + len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)

        # Warmup scan
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Entry scan: BERAUSDT LONG @ 5.0000 with ATR=0.25 (MAE=-1.2, MFE=1.8 -> stop clamped [4.35, 4.65], fallback 1.8*0.25=0.45 -> 4.55)
        entry_coin = _make_coin("BERAUSDT", transition="entered", direction="long", is_actionable=True, rank=1, mae=-1.2)
        entry_coin["price"] = 5.0
        entry_coin["atr"] = 0.25
        entry_coin["signal_state"]["entry_price"] = 5.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[entry_coin], now_epoch=2000.0) == 1
        await dispatcher.flush()
        assert dispatcher.get_status()["tracked_positions_count"] == 1
        assert "SL:" in sent_payloads[0]["text"]
        assert "Expected MFE:" in sent_payloads[0]["text"]
        assert "R:R Skew:" in sent_payloads[0]["text"]

        # Mid-candle raw "exited" flicker with positive EV MUST NOT fire exit (ZORA whipsaw fix)
        flicker = _make_coin("BERAUSDT", transition="exited", direction="neutral", is_actionable=False, rank=None)
        flicker["price"] = 5.05
        flicker["signal_state"]["smoothed_ev"] = 0.25
        flicker["signal_state"]["smoothed_ev_lcb"] = -0.05
        flicker["signal_state"]["dominant_regime"] = "coil"
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[flicker], now_epoch=2780.0) == 0
        assert dispatcher.get_status()["tracked_positions_count"] == 1

        # Push favorable peak to 5.60 (+12.00%, +2.4 ATR >= max(2.2, 1.8)) -> arms runner adaptive trail!
        peak_coin = _make_coin("BERAUSDT", transition="steady", direction="long", is_actionable=True, rank=1)
        peak_coin["price"] = 5.60
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[peak_coin], now_epoch=3200.0) == 0
        hist_live = dispatcher.get_history()
        assert hist_live["active_positions"][0]["phase"] == "runner"
        assert hist_live["active_positions"][0]["trailing_armed"] is True
        assert hist_live["active_positions"][0]["peak_pct"] == pytest.approx(12.0)
        assert hist_live["active_positions"][0]["delta_pct"] == pytest.approx(12.0)
        runner_stop = hist_live["active_positions"][0]["active_stop_price"]
        assert runner_stop is not None and runner_stop > 5.015

        # Pullback breaches adaptive trail stop -> fires EXIT · TOP EXHAUSTION as reply to msg_id 101
        lock_coin = _make_coin("BERAUSDT", transition="steady", direction="long", is_actionable=True, rank=1)
        lock_coin["price"] = runner_stop - 0.05
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[lock_coin], now_epoch=7040.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 0

        # Post-exit cooldown (2h = 7200s for 1h) blocks immediate re-entry
        reentry = _make_coin("BERAUSDT", transition="entered", direction="long", is_actionable=True, rank=1)
        reentry["price"] = 5.40
        reentry["signal_state"]["entry_price"] = 5.40
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[reentry], now_epoch=7100.0) == 0
        assert dispatcher.get_status()["drop_reasons"]["cooldown"] >= 1

        # Short entry -> structural ATR stop hit (short @ 10.0, ATR=0.25, adv_mae=1.2 -> fallback 1.8*0.25=0.45 -> stop=10.45)
        short_entry = _make_coin(
            "SOLUSDT",
            transition="entered",
            direction="short",
            is_actionable=True,
            rank=1,
            mfe=1.2,
            mae=-1.8,
            derivatives={
                "funding_rate": 0.00015,
                "oi_change_4h_pct": 6.4,
                "oi_accel_15m": 1.2,
                "whale_retail_divergence": -0.38,
                "top_positions_ls_ratio": 0.90,
                "global_ls_ratio": 1.30,
            },
        )
        short_entry["price"] = 10.0
        short_entry["atr"] = 0.25
        short_entry["signal_state"]["entry_price"] = 10.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[short_entry], now_epoch=7200.0) == 1
        await dispatcher.flush()

        short_stop = _make_coin("SOLUSDT", transition="steady", direction="short", is_actionable=True, rank=1)
        short_stop["price"] = 10.50
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[short_stop], now_epoch=7500.0) == 1

        await dispatcher.flush()
        assert len(sent_payloads) == 4

        long_exit_msg = sent_payloads[1]
        assert long_exit_msg["reply_to_message_id"] == 101
        assert long_exit_msg["allow_sending_without_reply"] is True
        assert "🎯 <b>EXIT · TOP EXHAUSTION | BERAUSDT (1h)</b>" in long_exit_msg["text"]
        assert "TOP EXHAUSTION" in long_exit_msg["text"]
        assert "جني أرباح عند القمة" in long_exit_msg["text"]
        assert "▲ LONG" in long_exit_msg["text"]
        assert "Peak: <code>+12.00%</code>" in long_exit_msg["text"]
        assert "1h 24m" in long_exit_msg["text"]

        short_exit_msg = sent_payloads[3]
        assert short_exit_msg["reply_to_message_id"] == 103
        assert short_exit_msg["allow_sending_without_reply"] is True
        assert "⛔ <b>EXIT · STRUCTURAL STOP | SOLUSDT (1h)</b>" in short_exit_msg["text"]
        assert "STRUCTURAL STOP" in short_exit_msg["text"]
        assert "كسر الوقف الهيكلي" in short_exit_msg["text"]
        assert "▼ SHORT" in short_exit_msg["text"]
        assert "$10.000 → $10.500" in short_exit_msg["text"]
        assert "-5.00%" in short_exit_msg["text"]
        assert "5m" in short_exit_msg["text"]
        await dispatcher.close()


@pytest.mark.asyncio
async def test_untracked_and_building_coins_never_fire_exit_alerts(monkeypatch: pytest.MonkeyPatch):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100301",
        TELEGRAM_ALERT_EXITS="true",
        TELEGRAM_INCLUDE_IGNITING_BUILDING="true",
    )
    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # WATCH · BUILDING alert must NOT be recorded in _tracked_positions
        bld = _make_coin(
            "AVAXUSDT",
            transition="building",
            direction="long",
            is_actionable=False,
            rank=1,
            ignition_status="igniting",
            confluence_tier="full_confluence",
        )
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[bld], now_epoch=1100.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 0

        # Untracked exited coin & previously-building exited coin must emit 0 exit alerts
        untracked_exit = _make_coin("DOGEUSDT", transition="exited", direction="neutral", is_actionable=False, rank=None)
        bld_exit = _make_coin("AVAXUSDT", transition="exited", direction="neutral", is_actionable=False, rank=None)
        assert (
            dispatcher.enqueue_transitions(
                market="crypto",
                timeframe="1h",
                coins=[untracked_exit, bld_exit],
                now_epoch=1200.0,
            )
            == 0
        )

        await dispatcher.flush()
        assert len(sent_texts) == 1
        assert "WATCH · BUILDING" in sent_texts[0]
        await dispatcher.close()


@pytest.mark.asyncio
async def test_long_only_mode_tracked_long_flip_to_short_emits_exit_flipped(monkeypatch: pytest.MonkeyPatch):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100302",
        TELEGRAM_ALERT_DIRECTIONS="long",
        TELEGRAM_ALERT_EXITS="true",
    )
    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Confirmed Long entry is alerted & tracked
        long_coin = _make_coin("BERAUSDT", transition="entered", direction="long", is_actionable=True, rank=1)
        long_coin["price"] = 4.0
        long_coin["signal_state"]["entry_price"] = 4.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[long_coin], now_epoch=2000.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 1

        # Coin flips to Short (suppressed by long-only filter) -> must fire EXIT · FLIPPED!
        short_flip = _make_coin("BERAUSDT", transition="flipped", direction="short", is_actionable=True, rank=1)
        short_flip["price"] = 4.2
        short_flip["signal_state"]["entry_price"] = 4.2
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[short_flip], now_epoch=3800.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 0

        # Subsequent scan still short must NOT double-fire
        short_steady = _make_coin("BERAUSDT", transition="steady", direction="short", is_actionable=True, rank=1)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[short_steady], now_epoch=3860.0) == 0

        await dispatcher.flush()
        assert len(sent_texts) == 2
        assert "🔴 <b>EXIT · FLIPPED | BERAUSDT (1h)</b>" in sent_texts[1]
        assert "خروج · انقلاب الاتجاه" in sent_texts[1]
        assert "▲ LONG" in sent_texts[1]
        assert "Reversed (Flipped)" in sent_texts[1]
        assert "انعكاس الإشارة" in sent_texts[1]
        assert "$4.0000 → $4.2000" in sent_texts[1]
        assert "+5.00%" in sent_texts[1]
        assert "30m" in sent_texts[1]
        await dispatcher.close()


@pytest.mark.asyncio
async def test_partial_scan_safety_and_post_candle_thesis_decay(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100303", TELEGRAM_ALERT_EXITS="true")
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 200 + len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        btc_entry = _make_coin("BTCUSDT", transition="entered", direction="long", is_actionable=True, rank=1)
        btc_entry["price"] = 90000.0
        btc_entry["atr"] = 2000.0
        btc_entry["signal_state"]["entry_price"] = 90000.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[btc_entry], now_epoch=2000.0) == 1
        await dispatcher.flush()

        # Partial scan omitting BTCUSDT must NOT trigger an exit (4:16 AM bug fix)
        other_coin = _make_coin("ETHUSDT", transition="steady", direction="neutral", is_actionable=False, rank=None)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[other_coin], now_epoch=6000.0) == 0
        assert dispatcher.get_status()["tracked_positions_count"] == 1

        # Inside entry candle (< 3600s) even ev_atr <= 0 + chop does NOT fire thesis_decay
        decay_coin = _make_coin("BTCUSDT", transition="steady", direction="neutral", is_actionable=False, rank=None, dominant_regime="chop")
        decay_coin["price"] = 89100.0
        decay_coin["signal_state"]["smoothed_ev"] = -0.1
        decay_coin["signal_state"]["smoothed_ev_lcb"] = -0.4
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[decay_coin], now_epoch=2800.0) == 0
        assert dispatcher.get_status()["tracked_positions_count"] == 1

        # Past 2 candles (>= 7200s): warming universe pauses thesis_decay
        cold_health = {"universe_total": 100, "universe_studied": 50}
        assert (
            dispatcher.enqueue_transitions(
                market="crypto", timeframe="1h", coins=[decay_coin], engine_health=cold_health, now_epoch=9300.0
            )
            == 0
        )
        assert dispatcher.get_status()["drop_reasons"]["warming"] >= 1
        assert dispatcher.get_status()["tracked_positions_count"] == 1

        # Warm universe: 3 consecutive decay scans fire thesis_decay on scan 3
        warm_health = {"universe_total": 100, "universe_studied": 95}
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[decay_coin], engine_health=warm_health, now_epoch=9400.0) == 0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[decay_coin], engine_health=warm_health, now_epoch=9500.0) == 0
        # Healthy scan resets decay counter to 0
        healthy_coin = _make_coin("BTCUSDT", transition="steady", direction="long", is_actionable=True, rank=1, dominant_regime="trend")
        healthy_coin["price"] = 89500.0
        healthy_coin["signal_state"]["smoothed_ev"] = 0.25
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[healthy_coin], engine_health=warm_health, now_epoch=9600.0) == 0

        # Now 3 consecutive warm decay scans -> exit!
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[decay_coin], engine_health=warm_health, now_epoch=9700.0) == 0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[decay_coin], engine_health=warm_health, now_epoch=9800.0) == 0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[decay_coin], engine_health=warm_health, now_epoch=9900.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 0

        await dispatcher.flush()
        assert len(sent_payloads) == 2
        assert sent_payloads[1]["reply_to_message_id"] == 201
        assert sent_payloads[1]["allow_sending_without_reply"] is True
        assert "⏳ <b>EXIT · THESIS EXPIRED | BTCUSDT (1h)</b>" in sent_payloads[1]["text"]
        assert "Thesis Expired" in sent_payloads[1]["text"]
        assert "انتهاء زخم الإشارة" in sent_payloads[1]["text"]
        assert "-1.00%" in sent_payloads[1]["text"]
        await dispatcher.close()


@pytest.mark.asyncio
async def test_alert_exits_toggle_off_suppresses_exits_and_reports_status(monkeypatch: pytest.MonkeyPatch):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100304",
        TELEGRAM_ALERT_DIRECTIONS="long",
        TELEGRAM_ALERT_EXITS="false",
    )
    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    client_http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    dispatcher = TelegramDispatcher(http_client=client_http, allow_in_pytest=True, min_interval_sec=0.0)
    monkeypatch.setattr(screener_router, "get_telegram_dispatcher", lambda: dispatcher)

    tc = TestClient(api_main.app)
    api_main.app.dependency_overrides[admin_mod.require_admin] = lambda: {"sub": "admin-test-id"}
    try:
        r_status = tc.get("/api/screener/telegram/status")
        assert r_status.status_code == 200
        assert r_status.json()["alert_exits"] is False
    finally:
        api_main.app.dependency_overrides.pop(admin_mod.require_admin, None)

    assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0
    entry = _make_coin("LINKUSDT", transition="entered", direction="long", is_actionable=True, rank=1)
    entry["price"] = 20.0
    entry["atr"] = 1.0
    entry["signal_state"]["entry_price"] = 20.0
    assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[entry], now_epoch=2000.0) == 1
    assert dispatcher.get_status()["tracked_positions_count"] == 1

    # Structural flip exits position cleanly without sending an exit message when alert_exits=false
    flipped = _make_coin("LINKUSDT", transition="flipped", direction="short", is_actionable=True, rank=1)
    assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[flipped], now_epoch=2600.0) == 0
    assert dispatcher.get_status()["tracked_positions_count"] == 0

    await dispatcher.flush()
    assert len(sent_texts) == 1
    assert "CONFIRMED · NEW" in sent_texts[0]
    await dispatcher.close()
    await client_http.aclose()


def test_format_exit_alert_omits_none_and_nan_fields():
    coin = {
        "symbol": "X<Y>USDT",
        "price": None,
        "quant": {"expected_value_atr": float("nan"), "ev_lcb": None},
        "signal_state": {
            "smoothed_ev": None,
            "smoothed_ev_lcb": None,
            "dominant_regime": None,
        },
        "regime_probs": {},
    }
    tracked = {"direction": "long", "entry_price": None, "entered_at": 1000.0, "setup_rank": 1}
    text, markup = format_exit_alert(
        coin=coin,
        timeframe="4h",
        tracked=tracked,
        lang="en",
        now_epoch=6040.0,
    )
    assert "None" not in text
    assert "NaN" not in text
    assert "EV:" not in text
    assert "LCB:" not in text
    assert "→" not in text
    assert "X&lt;Y&gt;USDT" in text
    assert "Held: <code>1h 24m</code>" in text
    assert "خروج من الإشارة" not in text
    assert len(markup["inline_keyboard"][0]) == 2


@pytest.mark.asyncio
async def test_tracked_positions_ttl_prune_after_7_days(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100305", TELEGRAM_ALERT_EXITS="true")
    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        entry = _make_coin("OLDUSDT", transition="entered", direction="long", is_actionable=True, rank=1)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[entry], now_epoch=2000.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 1

        # 7 days + 1s later, entry is pruned before exit detection so no stale exit fires
        exited = _make_coin("OLDUSDT", transition="exited", direction="neutral", is_actionable=False, rank=None)
        assert (
            dispatcher.enqueue_transitions(
                market="crypto",
                timeframe="1h",
                coins=[exited],
                now_epoch=2000.0 + 7 * 86400.0 + 1.0,
            )
            == 0
        )
        assert dispatcher.get_status()["tracked_positions_count"] == 0
        await dispatcher.flush()
        assert len(sent_texts) == 1
        await dispatcher.close()


@pytest.mark.asyncio
async def test_transition_aliases_rank_climb_catch_and_drop_reasons(monkeypatch: pytest.MonkeyPatch):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100401",
        TELEGRAM_ALERT_DIRECTIONS="long",
        TELEGRAM_MAX_RANK="5",
        TELEGRAM_ALERT_EXITS="true",
    )
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)

        # Scan 1 (cold boot): BOOTUSDT already active at #1 must NOT flood on scan 2
        boot_top = _make_coin("BOOTUSDT", transition="steady", direction="long", is_actionable=True, rank=1)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[boot_top], now_epoch=1000.0) == 0

        # Scan 2: alias "new" qualifies ENAUSDT; RANKCLIMB enters at #7 (dropped with reason "rank");
        # BOOTUSDT steady #1 is cold-boot suppressed; chop/extended/short counted in drop_reasons.
        ena_new = _make_coin("ENAUSDT", transition="new", direction="long", is_actionable=True, rank=2)
        climber_r7 = _make_coin("CLIMBUSDT", transition="new", direction="long", is_actionable=True, rank=7)
        chop_coin = _make_coin("CHOPUSDT", transition="new", direction="long", is_actionable=True, rank=1, chop_tier=1, dominant_regime="chop")
        ext_coin = _make_coin("EXTUSDT", transition="new", direction="long", is_actionable=True, rank=1, ignition_status="extended")
        short_coin = _make_coin("SHORTUSDT", transition="flip", direction="short", is_actionable=True, rank=1)
        q2 = dispatcher.enqueue_transitions(
            market="crypto",
            timeframe="1h",
            coins=[boot_top, ena_new, climber_r7, chop_coin, ext_coin, short_coin],
            now_epoch=1060.0,
        )
        assert q2 == 1

        # Scan 3: CLIMBUSDT climbs from #7 -> #3 while still steady & actionable -> fires ONCE!
        # ENAUSDT steady #2 stays tracked -> must NOT double-fire.
        ena_steady = _make_coin("ENAUSDT", transition="steady", direction="long", is_actionable=True, rank=2)
        climber_r3 = _make_coin("CLIMBUSDT", transition="steady", direction="long", is_actionable=True, rank=3)
        q3 = dispatcher.enqueue_transitions(
            market="crypto",
            timeframe="1h",
            coins=[boot_top, ena_steady, climber_r3],
            now_epoch=1120.0,
        )
        assert q3 == 1

        # Scan 4: CLIMBUSDT still steady #3 -> MUST NOT double-fire!
        q4 = dispatcher.enqueue_transitions(
            market="crypto",
            timeframe="1h",
            coins=[boot_top, ena_steady, climber_r3],
            now_epoch=1180.0,
        )
        assert q4 == 0

        await dispatcher.flush()
        assert len(sent_payloads) == 2
        assert "ENAUSDT" in sent_payloads[0]["text"]
        assert "CLIMBUSDT" in sent_payloads[1]["text"]

        status = dispatcher.get_status()
        assert status["scans_seen"]["crypto:1h"] == 4
        assert status["tracked_positions_count"] == 2
        assert status["drop_reasons"]["rank"] >= 1
        assert status["drop_reasons"]["chop"] >= 1
        assert status["drop_reasons"]["extended"] >= 1
        assert status["drop_reasons"]["direction"] >= 1
        assert status["drop_reasons"]["cold_boot"] >= 2
        assert len(status["last_enqueued_symbols"]) == 2
        assert status["last_enqueued_symbols"][0]["symbol"] == "CLIMBUSDT"
        assert status["last_enqueued_symbols"][1]["symbol"] == "ENAUSDT"
        assert status["worker_running"] is True
        await dispatcher.close()


@pytest.mark.asyncio
async def test_worker_thread_enqueue_via_attached_loop(monkeypatch: pytest.MonkeyPatch):
    import asyncio

    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100402", TELEGRAM_ALERT_DIRECTIONS="long")
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        dispatcher.attach_loop(asyncio.get_running_loop())

        coin = _make_coin("LAUSDT", transition="entered", direction="long", is_actionable=True, rank=3)

        # Call enqueue_transitions from a real worker thread (no running loop in thread)
        q1 = await asyncio.to_thread(
            dispatcher.enqueue_transitions,
            market="crypto",
            timeframe="1h",
            coins=[coin],
            now_epoch=2000.0,
        )
        assert q1 == 0

        q2 = await asyncio.to_thread(
            dispatcher.enqueue_transitions,
            market="crypto",
            timeframe="1h",
            coins=[coin],
            now_epoch=2060.0,
        )
        assert q2 == 1

        await dispatcher.flush()
        assert len(sent_payloads) == 1
        assert "LAUSDT" in sent_payloads[0]["text"]
        assert dispatcher.sent_count == 1
        assert dispatcher.get_status()["drop_reasons"]["no_loop"] == 0
        await dispatcher.close()


@pytest.mark.asyncio
async def test_end_to_end_real_scan_market_with_extra_symbols_dispatches_telegram(monkeypatch: pytest.MonkeyPatch):
    """Real pipeline test: screener_intelligence.scan_market (with watchlist extra_symbols)
    -> score_cross_section() -> TelegramDispatcher.enqueue_transitions() -> mocked sendMessage."""
    import screener_intelligence as si
    import screener_telegram as st

    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100403",
        TELEGRAM_ALERT_DIRECTIONS="long",
        TELEGRAM_MAX_RANK="5",
        TELEGRAM_ALERT_TIMEFRAMES="1h,4h",
        TELEGRAM_COOLDOWN_SEC="2700",
    )

    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_payloads)}})

    # Build realistic resolved historical snapshots strongly rewarding high rvol_log + coil
    resolved_rows: List[Dict[str, Any]] = []
    for i in range(40):
        pos = i % 2 == 0
        resolved_rows.append(
            {
                "symbol": f"HIST{i}USDT",
                "market": "crypto",
                "timeframe": "1h",
                "created_at": "2026-12-25T10:00:00Z",
                "y_4h": 2.4 if pos else -1.8,
                "mfe_4h": 3.0 if pos else 0.4,
                "mae_4h": -0.3 if pos else -2.2,
                "regime_probs": {"coil": 0.65, "trend": 0.2, "chop": 0.1, "squeeze_stress": 0.05},
                "z_vector": {
                    "rvol_log": 0.85 if pos else -0.85,
                    "atr_pct": -0.6 if pos else 0.6,
                    "atr_percentile": -0.5 if pos else 0.5,
                    "kaufman_efficiency": 0.2 if pos else -0.3,
                    "vwap_stretch_atr": -0.2 if pos else 0.8,
                    "ema20_stretch_atr": -0.2 if pos else 0.8,
                    "return_autocorr": 0.2 if pos else -0.2,
                    "mtf_alignment": 0.4 if pos else -0.4,
                },
            }
        )

    def _make_bars(symbol_idx: int, strong_coil: bool) -> List[Dict[str, float]]:
        bars: List[Dict[str, float]] = []
        base_ts = 1_766_600_000_000.0
        px = 10.0 + symbol_idx
        for b in range(60):
            drift = 0.0005 if strong_coil else (-0.0005 if symbol_idx % 2 == 0 else 0.0001)
            step = math.sin(b * 0.4 + symbol_idx) * (0.004 if strong_coil and b >= 45 else 0.015)
            o = px
            c = px * (1.0 + drift + step * 0.3)
            hi = max(o, c) * (1.003 if strong_coil and b >= 45 else 1.012)
            lo = min(o, c) * (0.997 if strong_coil and b >= 45 else 0.988)
            vol = 1000.0 if b < 58 else (5000.0 if strong_coil else 600.0)
            bars.append({"timestamp": base_ts + b * 3_600_000.0, "open": o, "high": hi, "low": lo, "close": c, "volume": vol})
            px = c
        return bars

    syms = ["ENAUSDT", "LAUSDT", "EDENUSDT"] + [f"ALT{i}USDT" for i in range(15)]
    state_holder = {"bullish": False}

    class _FakeCollector:
        async def fetch_tier1_bulk(self):
            bulk = {}
            for idx, sym in enumerate(syms):
                is_bull = state_holder["bullish"] and idx < 2
                bulk[sym] = {
                    "symbol": sym,
                    "mark_price": 10.0 + idx,
                    "index_price": 10.0 + idx,
                    "price_change_24h_pct": 1.2 if is_bull else -0.5,
                    "perp_volume_24h_usd": 50_000_000.0 - idx * 1_000_000.0,
                    "spot_volume_24h_usd": 20_000_000.0,
                    "spot_perp_vol_ratio": 0.4,
                    "funding_rate": -0.0001,
                    "funding_annualized_pct": -10.95,
                    "open_interest_usd": 15_000_000.0,
                    "oi_change_1h_pct": 3.0 if is_bull else -0.5,
                    "oi_change_4h_pct": 8.0 if is_bull else -1.0,
                    "oi_change_24h_pct": 12.0 if is_bull else 0.0,
                    "whale_retail_divergence": 0.45 if is_bull else -0.25,
                    "top_positions_ls_ratio": 1.8 if is_bull else 0.9,
                    "global_ls_ratio": 1.1 if is_bull else 1.2,
                    "taker_buy_sell_ratio": 1.4 if is_bull else 0.85,
                    "oi_accel_15m": 1.8 if is_bull else -0.5,
                    "positioning_tier": "full",
                    "exchange_source": "binance",
                }
            return bulk, "binance"

        def merge_cached_tier2(self, _sym: str, row: Dict[str, Any]) -> Dict[str, Any]:
            return row

        async def enrich_batch_tier2(self, _syms, bulk_map, **_kwargs):
            return bulk_map

        def get_exchange_health(self):
            return {"binance": {"status": "ok", "last_status_code": 200, "last_ok_at": None, "last_error": None, "in_cooldown": False}}

    class _FakeStorage:
        async def fetch_snapshots(self, **_kwargs):
            return resolved_rows

        async def fetch_ic_state(self, _market: str, _timeframe: str):
            return None

        def get_status(self):
            return {
                "persistence_mode": "memory_fallback",
                "configured": False,
                "memory_snapshot_count": len(resolved_rows),
                "memory_ic_keys": 0,
                "last_error": None,
            }

        async def record_snapshots(self, _rows):
            return 0

        async def resolve_due_snapshots(self, *_args, **_kwargs):
            return 0

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        monkeypatch.setattr(st, "get_telegram_dispatcher", lambda: dispatcher)

        engine = si.AdaptiveScreenerEngine(collector=_FakeCollector(), storage=_FakeStorage())
        for idx, sym in enumerate(syms):
            engine.store_bars_in_cache(sym, _make_bars(idx, strong_coil=False))

        # Seed IC state so positive rvol_log/coil produces genuine confirmed longs via real score_cross_section()
        engine._ic_cache["crypto:1h"] = {
            "ic_weights": {
                m: {"rvol_log": 0.45, "oi_change_4h_pct": 0.35, "whale_retail_divergence": 0.35}
                for m in si.REGIME_NAMES
            },
            "effective_n": {m: 80.0 for m in si.REGIME_NAMES} | {"global": 80.0},
            "sample_count": len(resolved_rows),
            "target_std_atr": 1.8,
        }

        # Warmup scan 1 WITH watchlist extra_symbols — ENAUSDT/LAUSDT start flat (neutral),
        # so cold-boot guard records scan 1 without flooding.
        await engine.scan_market(timeframe="1h", limit=500, market="crypto", extra_symbols=["BTCUSDT", "ETHUSDT"])
        assert dispatcher.get_status()["scans_seen"]["crypto:1h"] == 1
        assert dispatcher.sent_count == 0

        # Now ENAUSDT & LAUSDT transition into strong Coil + volume spike (simulating live breakout)
        for idx, sym in enumerate(syms):
            if sym in ("ENAUSDT", "LAUSDT"):
                engine.store_bars_in_cache(sym, _make_bars(idx, strong_coil=True))
        # Also switch collector data for ENAUSDT/LAUSDT to bullish flow on scans 2 & 3
        state_holder["bullish"] = True

        # Scan 2 (live poll with extra_symbols!) — force_refresh advances simulated bar state
        await engine.scan_market(timeframe="1h", limit=500, market="crypto", extra_symbols=["BTCUSDT", "ETHUSDT"], force_refresh=True)
        # Scan 3 confirms 2-scan entry streak in score_cross_section() -> transition="entered"
        res3 = await engine.scan_market(timeframe="1h", limit=500, market="crypto", extra_symbols=["BTCUSDT", "ETHUSDT"], force_refresh=True)
        await dispatcher.flush()

        confirmed_longs = [
            c["symbol"]
            for c in res3["coins"]
            if (c.get("signal_state") or {}).get("is_actionable") is True
            and (c.get("signal_state") or {}).get("direction") == "long"
        ]
        assert len(confirmed_longs) >= 1, f"Expected real score_cross_section() to emit a confirmed long, got {confirmed_longs}"
        assert dispatcher.sent_count >= 1
        assert dispatcher.get_status()["tracked_positions_count"] >= 1
        assert dispatcher.get_status()["scans_seen"]["crypto:1h"] == 3
        assert any(s in sent_payloads[0]["text"] for s in ("ENAUSDT", "LAUSDT"))
        await dispatcher.close()


@pytest.mark.asyncio
async def test_min_confluence_gate_blocks_tech_only_and_allows_fuel_and_full(
    monkeypatch: pytest.MonkeyPatch,
):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100501",
        TELEGRAM_MIN_CONFLUENCE="fuel",
        TELEGRAM_MAX_RANK="5",
    )
    cfg_default = load_telegram_config()
    assert cfg_default.min_confluence == "fuel"

    # Parsing variants (case-insensitive + invalid fallback to fuel)
    monkeypatch.setenv("TELEGRAM_MIN_CONFLUENCE", "FULL")
    assert load_telegram_config().min_confluence == "full"
    monkeypatch.setenv("TELEGRAM_MIN_CONFLUENCE", "TECH")
    assert load_telegram_config().min_confluence == "tech"
    monkeypatch.setenv("TELEGRAM_MIN_CONFLUENCE", "invalid_value")
    assert load_telegram_config().min_confluence == "fuel"
    monkeypatch.setenv("TELEGRAM_MIN_CONFLUENCE", "fuel")

    cfg = load_telegram_config()
    tech_coin = _make_coin("TECHUSDT", rank=1, confluence_tier="tech_only")
    fuel_coin = _make_coin("FUELUSDT", rank=2, confluence_tier="fuel_aligned")
    full_coin = _make_coin("FULLUSDT", rank=3, confluence_tier="full_confluence")
    climb_tech = _make_coin("CLTECHUSDT", transition="steady", rank=1, confluence_tier="tech_only")

    assert qualify_coin_for_alert(tech_coin, cfg) is None
    assert qualify_coin_for_alert(climb_tech, cfg, allow_rank_climb=True) is None
    assert qualify_coin_for_alert(fuel_coin, cfg) == (0, 2, "long", "confirmed")
    assert qualify_coin_for_alert(full_coin, cfg) == (0, 3, "long", "confirmed")

    # End-to-end dispatcher increments drop_reasons["confluence"]
    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0
        queued = dispatcher.enqueue_transitions(
            market="crypto",
            timeframe="1h",
            coins=[tech_coin, fuel_coin, full_coin, climb_tech],
            now_epoch=1060.0,
        )
        assert queued == 2
        await dispatcher.flush()

        assert len(sent_texts) == 2
        combined = "\n".join(sent_texts)
        assert "TECHUSDT" not in combined
        assert "CLTECHUSDT" not in combined
        assert "FUELUSDT" in combined
        assert "FULLUSDT" in combined

        status = dispatcher.get_status()
        assert status["min_confluence"] == "fuel"
        assert status["drop_reasons"]["confluence"] == 2
        await dispatcher.close()


@pytest.mark.asyncio
async def test_telegram_history_endpoint_records_delivered_entries_and_exits_without_secrets(
    monkeypatch: pytest.MonkeyPatch,
):
    secret_token = "555555:HISTORY_SECRET_TOKEN_XYZ"
    secret_chat = "-100999888777"
    _configure_env(
        monkeypatch,
        TELEGRAM_BOT_TOKEN=secret_token,
        TELEGRAM_CHAT_ID=secret_chat,
        TELEGRAM_ALERT_EXITS="true",
        TELEGRAM_MIN_CONFLUENCE="fuel",
    )

    fail_next = {"flag": False}

    def handler(_request: httpx.Request) -> httpx.Response:
        if fail_next["flag"]:
            return httpx.Response(500, json={"ok": False, "description": "boom"})
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 42}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        monkeypatch.setattr(screener_router, "get_telegram_dispatcher", lambda: dispatcher)

        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Delivered entry
        entry_coin = _make_coin(
            "AVAXUSDT",
            transition="entered",
            direction="long",
            rank=1,
            confluence_tier="fuel_aligned",
            setup_archetype="dip_accumulation",
            dominant_regime="coil",
        )
        entry_coin["price"] = 40.0
        entry_coin["signal_state"]["entry_price"] = 40.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[entry_coin], now_epoch=2000.0) == 1
        await dispatcher.flush()

        # Check active_positions & entry item via HTTP endpoint (no admin required)
        tc = TestClient(api_main.app)
        r1 = tc.get("/api/screener/telegram/history?limit=50")
        assert r1.status_code == 200
        assert secret_token not in r1.text
        assert secret_chat not in r1.text
        d1 = r1.json()
        assert len(d1["active_positions"]) == 1
        assert d1["active_positions"][0]["symbol"] == "AVAXUSDT"
        assert d1["active_positions"][0]["timeframe"] == "1h"
        assert len(d1["items"]) == 1
        e_item = d1["items"][0]
        assert e_item["event_type"] == "entry"
        assert e_item["symbol"] == "AVAXUSDT"
        assert e_item["timeframe"] == "1h"
        assert e_item["direction"] == "long"
        assert e_item["setup_rank"] == 1
        assert e_item["confluence_tier"] == "fuel_aligned"
        assert e_item["setup_archetype"] == "dip_accumulation"
        assert e_item["dominant_regime"] == "coil"
        assert e_item["entry_price"] == 40.0
        assert e_item["exit_price"] is None
        assert e_item["delta_pct"] is None
        assert e_item["hold_duration"] is None
        assert e_item["sent_at"]

        # Failed delivery must NOT appear in history
        fail_next["flag"] = True
        failed_coin = _make_coin("FAILUSDT", transition="entered", direction="long", rank=2, confluence_tier="full_confluence")
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[failed_coin], now_epoch=2100.0) == 1
        await dispatcher.flush()
        fail_next["flag"] = False

        # Delivered exit via structural flip 1h 30m (5400s) later @ 44.0 (+10.0%)
        exit_coin = _make_coin("AVAXUSDT", transition="flipped", direction="short", is_actionable=True, rank=1)
        exit_coin["price"] = 44.0
        exit_coin["signal_state"]["entry_price"] = 44.0
        monkeypatch.setenv("TELEGRAM_ALERT_DIRECTIONS", "long")
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[exit_coin], now_epoch=7400.0) == 1
        await dispatcher.flush()

        r2 = tc.get("/api/screener/telegram/history?limit=50")
        assert r2.status_code == 200
        assert secret_token not in r2.text
        assert secret_chat not in r2.text
        d2 = r2.json()
        assert len(d2["active_positions"]) == 0
        assert d2["reset_epoch"]
        assert len(d2["items"]) == 2
        # Newest first: exit_flipped then entry; failed FAILUSDT absent
        x_item = d2["items"][0]
        assert x_item["event_type"] == "exit_flipped"
        assert x_item["symbol"] == "AVAXUSDT"
        assert x_item["setup_rank"] is None
        assert x_item["entry_price"] == 40.0
        assert x_item["exit_price"] == 44.0
        assert x_item["delta_pct"] == 10.0
        assert x_item["hold_duration"] == "1h 30m"
        assert all(it["symbol"] != "FAILUSDT" for it in d2["items"])
        await dispatcher.close()


@pytest.mark.asyncio
async def test_low_lcb_gate_and_warming_universe_block_entries(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100601", TELEGRAM_MIN_LCB="0.02", TELEGRAM_MIN_STUDIED_RATIO="0.80")
    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        good = _make_coin("GOODUSDT", rank=1)
        low_lcb = _make_coin("LOWUSDT", rank=2)
        low_lcb["quant"]["ev_lcb"] = 0.01
        low_lcb["signal_state"]["smoothed_ev_lcb"] = 0.01
        neg_lcb = _make_coin("NEGUSDT", rank=3)
        neg_lcb["quant"]["ev_lcb"] = -0.05
        neg_lcb["signal_state"]["smoothed_ev_lcb"] = -0.05

        # Half-loaded universe blocks ALL new entries with drop_reasons["warming"]
        warming_health = {"universe_total": 100, "universe_studied": 40}
        assert (
            dispatcher.enqueue_transitions(
                market="crypto", timeframe="1h", coins=[good, low_lcb, neg_lcb], engine_health=warming_health, now_epoch=1060.0
            )
            == 0
        )
        assert dispatcher.get_status()["drop_reasons"]["warming"] >= 1

        # Warm universe lets GOODUSDT through and drops LOWUSDT & NEGUSDT under low_lcb
        warm_health = {"universe_total": 100, "universe_studied": 85}
        assert (
            dispatcher.enqueue_transitions(
                market="crypto", timeframe="1h", coins=[good, low_lcb, neg_lcb], engine_health=warm_health, now_epoch=1120.0
            )
            == 1
        )
        await dispatcher.flush()
        assert len(sent_texts) == 1
        assert "GOODUSDT" in sent_texts[0]
        assert dispatcher.get_status()["drop_reasons"]["low_lcb"] == 2
        await dispatcher.close()


@pytest.mark.asyncio
async def test_admin_reset_endpoint_auth_clears_state_and_posts_divider(monkeypatch: pytest.MonkeyPatch):
    from screener_intelligence import AdaptiveScreenerEngine
    from screener_storage import ScreenerStorage
    from screener_derivatives import DerivativesCollector

    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100701")
    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    http_client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    dispatcher = TelegramDispatcher(http_client=http_client, allow_in_pytest=True, min_interval_sec=0.0)
    storage = ScreenerStorage(supabase_url="", service_role_key="")
    await storage.insert_snapshots(
        [{"symbol": "BTCUSDT", "timeframe": "1h", "market": "crypto", "entry_price": 90000.0, "entry_atr": 1500.0}]
    )
    engine = AdaptiveScreenerEngine(collector=DerivativesCollector(), storage=storage)
    engine._prev_state[("crypto", "1h", "BTCUSDT")] = {"direction": "long"}

    monkeypatch.setattr(screener_router, "get_telegram_dispatcher", lambda: dispatcher)
    monkeypatch.setattr(screener_router, "get_screener_engine", lambda: engine)

    # Seed one active Telegram position
    assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0
    coin = _make_coin("BTCUSDT", rank=1)
    assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[coin], now_epoch=1060.0) == 1
    await dispatcher.flush()
    old_epoch = dispatcher.get_history()["reset_epoch"]

    tc = TestClient(api_main.app)
    # Non-admin rejected cleanly
    assert tc.post("/api/screener/admin/reset", json={}).status_code == 401

    api_main.app.dependency_overrides[admin_mod.require_admin] = lambda: {"sub": "admin-test-id"}
    try:
        r = tc.post("/api/screener/admin/reset", json={})
        assert r.status_code == 200
        body = r.json()
        assert body["ok"] is True
        assert body["reset_epoch"] != old_epoch
        assert body["cleared"]["telegram_positions"] == 1
        assert body["cleared"]["oos_rows_deleted"] == 1
        assert body["cleared"]["ic_weights_reset"] is True
        assert body["cleared"]["telegram_notified"] is True

        # Verify reset divider sent and all caches reset cleanly
        assert any("SYSTEM RESET · Clean Benchmark Started" in t for t in sent_texts)
        assert dispatcher.get_status()["tracked_positions_count"] == 0
        assert dispatcher.get_status()["scans_seen"] == {}
        assert engine._prev_state == {}

        health = await engine.get_engine_health("crypto", "1h")
        assert health["sample_count"] == 0
        assert health["oos_hit_rate"] is None
        assert health["mean_realized_ev_atr"] is None
    finally:
        api_main.app.dependency_overrides.pop(admin_mod.require_admin, None)
        await dispatcher.close()
        await http_client.aclose()


@pytest.mark.asyncio
async def test_max_open_positions_cap_default_5_blocks_6th_until_exit(monkeypatch: pytest.MonkeyPatch):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100801",
        TELEGRAM_MAX_RANK="10",
        TELEGRAM_ALERT_EXITS="true",
    )
    monkeypatch.delenv("TELEGRAM_MAX_OPEN_POSITIONS", raising=False)
    assert load_telegram_config().max_open_positions == 5

    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # 6 qualifying coins in one scan -> only top 5 accepted, 6th dropped under max_open
        batch = []
        for i in range(1, 7):
            c = _make_coin(f"CAP{i}USDT", rank=i, is_actionable=True, transition="entered")
            c["price"] = 10.0
            c["atr"] = 0.5
            c["signal_state"]["entry_price"] = 10.0
            batch.append(c)

        q1 = dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=batch, now_epoch=1060.0)
        assert q1 == 5
        assert dispatcher.get_status()["tracked_positions_count"] == 5
        assert dispatcher.get_status()["drop_reasons"]["max_open"] == 1
        assert dispatcher.get_status()["max_open_positions"] == 5

        # Next scan: 6th coin STILL blocked while all 5 slots remain open
        q2 = dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=batch, now_epoch=1120.0)
        assert q2 == 0
        assert dispatcher.get_status()["drop_reasons"]["max_open"] == 2

        # Stop out CAP1USDT -> frees 1 slot immediately
        cap1_stop = _make_coin("CAP1USDT", rank=1, is_actionable=True, transition="steady")
        cap1_stop["price"] = 9.0
        q_exit = dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[cap1_stop], now_epoch=1200.0)
        assert q_exit == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 4

        # Now CAP6USDT can immediately take the freed 5th slot
        q3 = dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[batch[5]], now_epoch=1260.0)
        assert q3 == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 5
        await dispatcher.flush()
        await dispatcher.close()


@pytest.mark.asyncio
async def test_stale_time_stop_exits_after_12_candles_and_keeps_protected_winner(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100802", TELEGRAM_ALERT_EXITS="true")
    monkeypatch.delenv("TELEGRAM_MAX_HOLD_CANDLES", raising=False)
    monkeypatch.delenv("TELEGRAM_MAX_STALE_CANDLES", raising=False)
    assert load_telegram_config().max_stale_candles == 12.0

    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 500 + len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # STALEUSDT stays sideways (developing, ev_atr < 0.15); WINUSDT enters free_roll (+1.6 ATR)
        stale = _make_coin("STALEUSDT", rank=1, is_actionable=True, transition="entered")
        stale["price"] = 10.0
        stale["atr"] = 0.5
        stale["signal_state"]["entry_price"] = 10.0

        win = _make_coin("WINUSDT", rank=2, is_actionable=True, transition="entered")
        win["price"] = 10.0
        win["atr"] = 0.5
        win["signal_state"]["entry_price"] = 10.0

        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[stale, win], now_epoch=2000.0) == 2
        await dispatcher.flush()

        # Push WINUSDT above entry + 1.5 ATR (10.80 = +1.6 ATR, +8%) so phase becomes free_roll
        win_rally = _make_coin("WINUSDT", rank=2, is_actionable=True, transition="steady")
        win_rally["price"] = 10.80
        win_rally["signal_state"]["smoothed_ev"] = 0.05
        stale_flat = _make_coin("STALEUSDT", rank=1, is_actionable=True, transition="steady")
        stale_flat["price"] = 10.10
        stale_flat["signal_state"]["smoothed_ev"] = 0.10  # < 0.15 comatose

        # At 11h 59m (43140s) neither should time-stop
        assert dispatcher.enqueue_transitions(
            market="crypto", timeframe="1h", coins=[stale_flat, win_rally], now_epoch=2000.0 + 43140.0
        ) == 0
        assert dispatcher.get_status()["tracked_positions_count"] == 2

        # At 12h (43200s), STALEUSDT exits as thesis_decay while free_roll WINUSDT stays open!
        assert dispatcher.enqueue_transitions(
            market="crypto", timeframe="1h", coins=[stale_flat, win_rally], now_epoch=2000.0 + 43200.0
        ) == 1
        await dispatcher.flush()

        hist = dispatcher.get_history()
        assert len(hist["active_positions"]) == 1
        assert hist["active_positions"][0]["symbol"] == "WINUSDT"
        assert hist["active_positions"][0]["phase"] == "free_roll"
        assert hist["items"][0]["symbol"] == "STALEUSDT"
        assert hist["items"][0]["exit_reason"] == "thesis_decay"
        await dispatcher.close()


@pytest.mark.asyncio
async def test_price_source_mismatch_skips_stop_and_extreme_funding_blocked(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100803", TELEGRAM_ALERT_EXITS="true")
    monkeypatch.delenv("TELEGRAM_MAX_ABS_FUNDING_PCT", raising=False)
    monkeypatch.delenv("TELEGRAM_MAX_ABS_BASIS_PCT", raising=False)

    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 600 + len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Extreme negative funding (-1.05% per interval) and extreme basis (+2.5%) MUST be dropped
        moca = _make_coin("MOCAUSDT", rank=1, is_actionable=True, transition="entered")
        moca["derivatives"]["funding_rate"] = -0.0105  # -1.05%
        basis_bad = _make_coin("BASISUSDT", rank=2, is_actionable=True, transition="entered")
        basis_bad["derivatives"]["basis_pct"] = 2.5

        ok_coin = _make_coin("MEUSDT", rank=3, is_actionable=True, transition="entered")
        ok_coin["price"] = 1.0
        ok_coin["atr"] = 0.03
        ok_coin["price_source"] = "bybit_perp"
        ok_coin["signal_state"]["entry_price"] = 1.0
        ok_coin["derivatives"]["funding_rate"] = -0.0010  # -0.10% ok

        q1 = dispatcher.enqueue_transitions(
            market="crypto", timeframe="1h", coins=[moca, basis_bad, ok_coin], now_epoch=2000.0
        )
        assert q1 == 1
        assert dispatcher.get_status()["drop_reasons"]["extreme_funding"] == 2
        await dispatcher.flush()

        # Cross-feed tick reports -8% drop from "spot" instead of "bybit_perp" -> MUST SKIP stop & peak!
        spot_flip = _make_coin("MEUSDT", rank=3, is_actionable=True, transition="steady")
        spot_flip["price"] = 0.92
        spot_flip["price_source"] = "spot"
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[spot_flip], now_epoch=2060.0) == 0
        hist = dispatcher.get_history()
        assert len(hist["active_positions"]) == 1
        assert hist["active_positions"][0]["current_price"] == 1.0
        assert hist["active_positions"][0]["peak_price"] == 1.0

        # Real phantom +10% spike from mismatched "binance_perp" also MUST NOT arm trailing
        bn_spike = _make_coin("MEUSDT", rank=3, is_actionable=True, transition="steady")
        bn_spike["price"] = 1.10
        bn_spike["price_source"] = "binance_perp"
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[bn_spike], now_epoch=2120.0) == 0
        assert dispatcher.get_history()["active_positions"][0]["trailing_armed"] is False

        # Genuine stop on matching "bybit_perp" feed DOES exit cleanly
        real_stop = _make_coin("MEUSDT", rank=3, is_actionable=True, transition="steady")
        real_stop["price"] = 0.95
        real_stop["price_source"] = "bybit_perp"
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[real_stop], now_epoch=2180.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 0
        await dispatcher.flush()
        await dispatcher.close()


@pytest.mark.asyncio
async def test_already_open_same_direction_blocks_duplicate_confirmed_new_even_after_cooldown(
    monkeypatch: pytest.MonkeyPatch,
):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100804",
        TELEGRAM_COOLDOWN_SEC="60",
        TELEGRAM_ALERT_EXITS="true",
    )
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 700 + len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        eden = _make_coin("EDENUSDT", rank=1, is_actionable=True, transition="entered")
        eden["price"] = 1.0
        eden["atr"] = 0.05
        eden["signal_state"]["entry_price"] = 1.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[eden], now_epoch=2000.0) == 1
        await dispatcher.flush()
        original_entered_at = dispatcher.get_history()["active_positions"][0]["entered_at"]

        # Long past cooldown_sec (60s -> +3600s later), raw screener cycles back to transition="entered"
        # with a new entry price -> MUST hard-block under already_open and NEVER overwrite tracked position!
        eden_dup = _make_coin("EDENUSDT", rank=1, is_actionable=True, transition="entered")
        eden_dup["price"] = 1.01
        eden_dup["atr"] = 0.05
        eden_dup["signal_state"]["entry_price"] = 1.01
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[eden_dup], now_epoch=5600.0) == 0
        assert dispatcher.get_status()["drop_reasons"]["already_open"] == 1

        # Also test "new" alias and "steady" rank climb
        eden_new = _make_coin("EDENUSDT", rank=1, is_actionable=True, transition="new")
        eden_new["price"] = 1.01
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[eden_new], now_epoch=5660.0) == 0
        assert dispatcher.get_status()["drop_reasons"]["already_open"] == 2

        active = dispatcher.get_history()["active_positions"][0]
        assert active["entry_price"] == 1.0
        assert active["entered_at"] == original_entered_at
        assert len(sent_payloads) == 1
        await dispatcher.close()


@pytest.mark.asyncio
async def test_evaluate_active_position_prices_stop_profit_lock_and_source_lock(
    monkeypatch: pytest.MonkeyPatch,
):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100805",
        TELEGRAM_COOLDOWN_SEC="60",
        TELEGRAM_ALERT_EXITS="true",
    )
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 900 + len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.evaluate_active_position_prices({"BTCUSDT": (1.0, "bybit_perp")}, now_epoch=1000.0) == 0

        # Cold-boot scan
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Open LONG on SOLUSDT (entry=100, atr=4 -> stop ~95.2, trail arms at 104)
        # and LONG on AVAXUSDT (entry=50, atr=2 -> stop ~47.6)
        sol = _make_coin("SOLUSDT", rank=1, is_actionable=True, transition="entered")
        sol["price"] = 100.0
        sol["price_source"] = "bybit_perp"
        sol["atr"] = 4.0
        sol["signal_state"]["entry_price"] = 100.0

        avax = _make_coin("AVAXUSDT", rank=2, is_actionable=True, transition="entered")
        avax["price"] = 50.0
        avax["price_source"] = "bybit_perp"
        avax["atr"] = 2.0
        avax["signal_state"]["entry_price"] = 50.0

        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[sol, avax], now_epoch=1060.0) == 2
        await dispatcher.flush()
        assert len(sent_payloads) == 2
        sol_entry_msg_id = 901
        avax_entry_msg_id = 902

        # Mismatched price_source ("spot") crash tick MUST be completely ignored
        assert (
            dispatcher.evaluate_active_position_prices(
                {"SOLUSDT": (120.0, "spot"), "AVAXUSDT": (30.0, "binance_perp")},
                now_epoch=1105.0,
            )
            == 0
        )
        assert dispatcher.get_status()["tracked_positions_count"] == 2

        # Matching source: SOL arms runner trail at 110 (+2.5 ATR), AVAX stays open at 49.5
        assert (
            dispatcher.evaluate_active_position_prices(
                {"SOLUSDT": (110.0, "bybit_perp"), "AVAXUSDT": (49.5, "bybit_perp")},
                now_epoch=1150.0,
            )
            == 0
        )
        sol_hist = next(p for p in dispatcher.get_history()["active_positions"] if p["symbol"] == "SOLUSDT")
        assert sol_hist["phase"] == "runner"
        assert sol_hist["active_stop_price"] is not None

        # Matching source: SOL pulls back below trail stop -> triggers top_exhaustion reply-linked exit!
        # AVAX drops to 46.5 (below structural stop ~46.8) -> triggers invalidated reply-linked exit!
        exits = dispatcher.evaluate_active_position_prices(
            {"SOLUSDT": (sol_hist["active_stop_price"] - 0.1, "bybit_perp"), "AVAXUSDT": (46.5, "bybit_perp")},
            now_epoch=1195.0,
        )
        await dispatcher.flush()
        assert exits == 2
        assert dispatcher.get_status()["tracked_positions_count"] == 0
        assert len(sent_payloads) == 4

        exit_texts = {p["text"]: p for p in sent_payloads[2:]}
        sol_exit = next(p for txt, p in exit_texts.items() if "SOLUSDT" in txt)
        avax_exit = next(p for txt, p in exit_texts.items() if "AVAXUSDT" in txt)
        assert "TOP EXHAUSTION" in sol_exit["text"]
        assert sol_exit["reply_to_message_id"] == sol_entry_msg_id
        assert "41%" in sol_exit["text"]  # preserved last_regime_prob from entry!
        assert "STRUCTURAL STOP" in avax_exit["text"]
        assert avax_exit["reply_to_message_id"] == avax_entry_msg_id
        await dispatcher.close()



def test_symmetric_anti_chase_crowded_trap_move_potential_and_flow_gates(
    monkeypatch: pytest.MonkeyPatch,
):
    _configure_env(
        monkeypatch,
        TELEGRAM_ALERT_DIRECTIONS="both",
        TELEGRAM_FRICTION_PCT="0.30",
        TELEGRAM_MAX_CHASE_ATR="1.5",
        TELEGRAM_MIN_FRICTION_MULT="5.0",
        TELEGRAM_MIN_MFE_MAE_RATIO="1.50",
    )
    cfg = load_telegram_config()

    # 1. Long blocks chasing high +EMA20 (> 1.5 ATR and extended + > 0.75 ATR)
    long_chase = _make_coin("LCHASEUSDT", direction="long", mfe=2.0, mae=-0.6)
    long_chase["price"] = 100.0
    long_chase["atr"] = 2.0
    long_chase["raw_features"] = {"ema20_stretch_atr": 1.65}
    assert qualify_coin_for_alert(long_chase, cfg) is None

    long_ext_chase = _make_coin(
        "LEXTUSDT", direction="long", ignition_status="extended", mfe=2.0, mae=-0.6
    )
    long_ext_chase["price"] = 100.0
    long_ext_chase["atr"] = 2.0
    long_ext_chase["raw_features"] = {"ema20_stretch_atr": 0.90}
    assert qualify_coin_for_alert(long_ext_chase, cfg) is None

    # Short ALLOWS high +EMA20 (selling a stretched top — even when marked extended!)
    short_top = _make_coin(
        "STOPUSDT",
        direction="short",
        ignition_status="extended",
        setup_archetype="rip_distribution",
        mfe=0.5,
        mae=-2.2,
        derivatives={
            "funding_rate": 0.0002,
            "whale_retail_divergence": -0.35,
        },
    )
    short_top["price"] = 100.0
    short_top["atr"] = 2.0
    short_top["raw_features"] = {"ema20_stretch_atr": 2.10}
    assert qualify_coin_for_alert(short_top, cfg) == (0, 1, "short", "confirmed")

    # Short BLOCKS deeply negative -EMA20 (< -1.5 ATR — chasing crashed bottom)
    short_chase_bot = _make_coin(
        "SCHASEUSDT",
        direction="short",
        mfe=0.5,
        mae=-2.2,
        derivatives={"funding_rate": 0.0002, "whale_retail_divergence": -0.35},
    )
    short_chase_bot["price"] = 100.0
    short_chase_bot["atr"] = 2.0
    short_chase_bot["raw_features"] = {"ema20_stretch_atr": -1.75}
    assert qualify_coin_for_alert(short_chase_bot, cfg) is None

    # 2. Low-move micro-coil (SXT-like: mfe_atr=1.8, atr_pct=0.5% -> 0.90% < 5 * 0.30% = 1.50%) blocked both sides
    sxt_long = _make_coin("SXTLUSDT", direction="long", mfe=1.8, mae=-0.6)
    sxt_long["price"] = 1.0
    sxt_long["atr_pct"] = 0.5
    assert qualify_coin_for_alert(sxt_long, cfg) is None

    sxt_short = _make_coin(
        "SXTSUSDT",
        direction="short",
        mfe=0.6,
        mae=-1.8,
        derivatives={"funding_rate": 0.0001, "whale_retail_divergence": -0.25},
    )
    sxt_short["price"] = 1.0
    sxt_short["atr_pct"] = 0.5
    assert qualify_coin_for_alert(sxt_short, cfg) is None

    # Low MFE / |MAE| < 1.50 blocked both sides
    bad_skew_long = _make_coin("SKWLUSDT", direction="long", mfe=1.2, mae=-1.0)
    bad_skew_long["price"] = 10.0
    bad_skew_long["atr_pct"] = 3.0
    assert qualify_coin_for_alert(bad_skew_long, cfg) is None

    bad_skew_short = _make_coin(
        "SKWSUSDT",
        direction="short",
        mfe=1.0,
        mae=-1.2,
        derivatives={"funding_rate": 0.0001, "whale_retail_divergence": -0.25},
    )
    bad_skew_short["price"] = 10.0
    bad_skew_short["atr_pct"] = 3.0
    assert qualify_coin_for_alert(bad_skew_short, cfg) is None

    # 3. Flow confirmation: opposing flow without ignition blocks; silent_oi_absorption helps Long only
    no_flow_long = _make_coin(
        "NFLUSDT",
        direction="long",
        ignition_status="coiling",
        mfe=2.0,
        mae=-0.6,
        derivatives={"funding_rate": 0.0, "whale_retail_divergence": -0.2},
    )
    assert qualify_coin_for_alert(no_flow_long, cfg) is None

    oi_abs_long = _make_coin(
        "OILUSDT",
        direction="long",
        ignition_status="coiling",
        mfe=2.0,
        mae=-0.6,
        derivatives={"funding_rate": 0.0, "whale_retail_divergence": -0.2, "oi_absorption": 1.2},
    )
    assert qualify_coin_for_alert(oi_abs_long, cfg) == (0, 1, "long", "confirmed")

    oi_abs_short = _make_coin(
        "OISUSDT",
        direction="short",
        ignition_status="coiling",
        mfe=0.6,
        mae=-2.0,
        derivatives={"funding_rate": 0.0, "whale_retail_divergence": 0.2, "oi_absorption": 1.2},
    )
    assert qualify_coin_for_alert(oi_abs_short, cfg) is None

    # Igniting + rvol >= 1.0 confirms even without whale divergence
    ign_rvol_short = _make_coin(
        "IGNRUSDT",
        direction="short",
        ignition_status="igniting",
        mfe=0.6,
        mae=-2.0,
        derivatives={"funding_rate": 0.0, "whale_retail_divergence": 0.1},
    )
    ign_rvol_short["raw_features"] = {"rvol_log": math.log(1.4)}
    assert qualify_coin_for_alert(ign_rvol_short, cfg) == (0, 1, "short", "confirmed")

    # 4. Crowded trap guards
    short_squeeze_trap = _make_coin(
        "SQZUSDT",
        direction="short",
        dominant_regime="squeeze_stress",
        ignition_status="igniting",
        mfe=0.5,
        mae=-2.2,
        derivatives={"funding_rate": -0.0020, "whale_retail_divergence": 0.25},  # -0.20% <= -0.15%
    )
    short_squeeze_trap["raw_features"] = {"rvol_log": math.log(1.5)}
    assert qualify_coin_for_alert(short_squeeze_trap, cfg) is None

    long_crowded_trap = _make_coin(
        "CTOPUSDT",
        direction="long",
        ignition_status="igniting",
        mfe=2.2,
        mae=-0.5,
        derivatives={"funding_rate": 0.0020, "whale_retail_divergence": -0.25},  # +0.20% >= +0.15%
    )
    long_crowded_trap["raw_features"] = {"rvol_log": math.log(1.5)}
    assert qualify_coin_for_alert(long_crowded_trap, cfg) is None


@pytest.mark.asyncio
async def test_structural_swing_stop_small_move_stays_developing_and_free_roll_be_shield(
    monkeypatch: pytest.MonkeyPatch,
):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100910",
        TELEGRAM_ALERT_DIRECTIONS="both",
        TELEGRAM_FRICTION_PCT="0.30",
        TELEGRAM_ALERT_EXITS="true",
    )
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 1000 + len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Long with tight swing_low=99.0 (raw_dist = 1.0 + 0.35*1.0 = 1.35 < min 1.4*1.0 -> clamped to 1.4 -> SL 98.60)
        long_coin = _make_coin("SWLUSDT", direction="long", mfe=2.4, mae=-0.8)
        long_coin["price"] = 100.0
        long_coin["atr"] = 1.0
        long_coin["swing_low"] = 99.0
        long_coin["signal_state"]["entry_price"] = 100.0

        # Short with wide swing_high=106.0 (adv_mae=0.8 -> max_stop_dist=max(2.2, 1.8*1.0)*1.0=2.2 -> SL 102.20)
        short_coin = _make_coin(
            "SWHUSDT",
            direction="short",
            mfe=0.8,
            mae=-2.4,
            derivatives={"funding_rate": 0.0001, "whale_retail_divergence": -0.4},
        )
        short_coin["price"] = 100.0
        short_coin["atr"] = 1.0
        short_coin["swing_high"] = 106.0
        short_coin["signal_state"]["entry_price"] = 100.0

        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[long_coin, short_coin], now_epoch=1060.0) == 2
        await dispatcher.flush()

        pos_map = {p["symbol"]: p for p in dispatcher.get_history()["active_positions"]}
        assert pos_map["SWLUSDT"]["active_stop_price"] == pytest.approx(98.60)
        assert pos_map["SWLUSDT"]["breakeven_price"] == pytest.approx(100.30)
        assert pos_map["SWHUSDT"]["active_stop_price"] == pytest.approx(102.20)
        assert pos_map["SWHUSDT"]["breakeven_price"] == pytest.approx(99.70)

        # Small +0.89% move on Long (0.89 ATR < 1.5 ATR and < 0.90% fee buffer) MUST stay developing!
        # Pullback to +0.39% MUST NOT exit at a micro-profit!
        small_up = _make_coin("SWLUSDT", transition="steady", direction="long")
        small_up["price"] = 100.89
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[small_up], now_epoch=1200.0) == 0
        small_retrace = _make_coin("SWLUSDT", transition="steady", direction="long")
        small_retrace["price"] = 100.39
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[small_retrace], now_epoch=1300.0) == 0
        assert next(p for p in dispatcher.get_history()["active_positions"] if p["symbol"] == "SWLUSDT")["phase"] == "developing"

        # Breakout >= 1.5 ATR & >= 0.90%: Long -> 101.60 (+1.6 ATR), Short -> 98.40 (+1.6 ATR) -> BOTH enter free_roll!
        long_bo = _make_coin("SWLUSDT", transition="steady", direction="long")
        long_bo["price"] = 101.60
        short_bo = _make_coin("SWHUSDT", transition="steady", direction="short")
        short_bo["price"] = 98.40
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[long_bo, short_bo], now_epoch=1500.0) == 0
        pos_map = {p["symbol"]: p for p in dispatcher.get_history()["active_positions"]}
        assert pos_map["SWLUSDT"]["phase"] == "free_roll"
        assert pos_map["SWLUSDT"]["active_stop_price"] == pytest.approx(100.30)
        assert pos_map["SWHUSDT"]["phase"] == "free_roll"
        assert pos_map["SWHUSDT"]["active_stop_price"] == pytest.approx(99.70)

        # Survive healthy retest above BE (100.60 Long, 99.40 Short)
        long_rt = _make_coin("SWLUSDT", transition="steady", direction="long")
        long_rt["price"] = 100.60
        short_rt = _make_coin("SWHUSDT", transition="steady", direction="short")
        short_rt["price"] = 99.40
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[long_rt, short_rt], now_epoch=1600.0) == 0

        # Retrace to BE triggers breakeven_shield on BOTH Long & Short
        long_be = _make_coin("SWLUSDT", transition="steady", direction="long")
        long_be["price"] = 100.25
        short_be = _make_coin("SWHUSDT", transition="steady", direction="short")
        short_be["price"] = 99.75
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[long_be, short_be], now_epoch=1700.0) == 2
        await dispatcher.flush()

        exits = [p["text"] for p in sent_payloads[2:]]
        assert any("BREAKEVEN SHIELD" in t and "SWLUSDT" in t for t in exits)
        assert any("BREAKEVEN SHIELD" in t and "SWHUSDT" in t for t in exits)
        await dispatcher.close()


@pytest.mark.asyncio
async def test_exhaustion_climax_tightens_trail_monotonically_and_fires_bottom_exhaustion_short(
    monkeypatch: pytest.MonkeyPatch,
):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100911",
        TELEGRAM_ALERT_DIRECTIONS="both",
        TELEGRAM_FRICTION_PCT="0.30",
        TELEGRAM_ALERT_EXITS="true",
    )
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 1100 + len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Open Short @ 100, ATR=2.0, MFE/MAE favorable down -2.2 ATR
        short_entry = _make_coin(
            "BOTUSDT",
            direction="short",
            mfe=0.6,
            mae=-2.2,
            derivatives={"funding_rate": 0.0001, "whale_retail_divergence": -0.4},
        )
        short_entry["price"] = 100.0
        short_entry["price_source"] = "bybit_perp"
        short_entry["atr"] = 2.0
        short_entry["signal_state"]["entry_price"] = 100.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[short_entry], now_epoch=1060.0) == 1
        await dispatcher.flush()

        # Huge dump to 94.0 (+3.0 ATR) with extreme bottom exhaustion signals
        climax_coin = _make_coin(
            "BOTUSDT",
            transition="steady",
            direction="long",  # opposite direction turn -> +0.20
            setup_archetype="dip_accumulation",
            mfe=0.6,
            mae=-2.2,
            derivatives={"funding_rate": -0.0002, "whale_retail_divergence": 0.5},  # opposing flow -> +0.15
        )
        climax_coin["price"] = 94.0
        climax_coin["price_source"] = "bybit_perp"
        climax_coin["atr"] = 2.0
        climax_coin["signal_state"]["smoothed_ev"] = -0.1  # ev_fade = 1.0
        climax_coin["raw_features"] = {
            "ema20_stretch_atr": -3.6,  # s_stretch = 1.0
            "vwap_stretch_atr": -3.6,
            "atr_percentile": 0.99,     # s_vol = 1.0
            "taker_bs_log": 0.5,        # opposing flow
        }
        # Note: direction="long" is_actionable=True would trigger flip exit; keep is_actionable=False to test exhaustion trail!
        climax_coin["signal_state"]["is_actionable"] = False
        climax_coin["signal_state"]["direction"] = "neutral"
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[climax_coin], now_epoch=1200.0) == 0

        pos = dispatcher.get_history()["active_positions"][0]
        assert pos["phase"] == "climax"
        assert pos["exhaustion_score"] >= 0.65
        assert pos["trail_atr_mult"] <= 0.99
        tight_stop = pos["active_stop_price"]
        assert tight_stop is not None and tight_stop < 97.0

        # Monotonic ratchet: even if exhaustion drops and ATR spikes on next scan, stop MUST NOT loosen!
        cool_coin = _make_coin(
            "BOTUSDT",
            transition="steady",
            direction="neutral",
            is_actionable=False,
            setup_archetype="rip_distribution",
            derivatives={"funding_rate": 0.0001, "whale_retail_divergence": -0.5},
        )
        cool_coin["price"] = 94.2
        cool_coin["price_source"] = "bybit_perp"
        cool_coin["atr"] = 5.0
        cool_coin["signal_state"]["smoothed_ev"] = 0.5
        cool_coin["raw_features"] = {"ema20_stretch_atr": 0.0, "atr_percentile": 0.2}
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[cool_coin], now_epoch=1300.0) == 0
        pos_after = dispatcher.get_history()["active_positions"][0]
        assert pos_after["active_stop_price"] <= tight_stop

        # 45s lightweight price-tick bounce above tight_stop triggers BOTTOM EXHAUSTION reply!
        exits = dispatcher.evaluate_active_position_prices(
            {"BOTUSDT": (tight_stop + 0.2, "bybit_perp")},
            now_epoch=1345.0,
        )
        await dispatcher.flush()
        assert exits == 1
        assert "BOTTOM EXHAUSTION" in sent_payloads[1]["text"]
        assert "جني أرباح عند القاع" in sent_payloads[1]["text"]
        assert sent_payloads[1]["reply_to_message_id"] == 1101
        await dispatcher.close()


@pytest.mark.asyncio
async def test_smart_slot_rotation_replaces_dead_developing_and_protects_winners(
    monkeypatch: pytest.MonkeyPatch,
):
    _configure_env(
        monkeypatch,
        TELEGRAM_CHAT_ID="-100912",
        TELEGRAM_MAX_RANK="5",
        TELEGRAM_MAX_OPEN_POSITIONS="5",
        TELEGRAM_ALERT_EXITS="true",
    )
    sent_payloads: List[Dict[str, Any]] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_payloads.append(body)
        return httpx.Response(200, json={"ok": True, "result": {"message_id": 1200 + len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Open 5 positions at t=2000
        open_batch = []
        for i in range(1, 6):
            c = _make_coin(f"SLOT{i}USDT", rank=i, is_actionable=True, transition="entered")
            c["price"] = 10.0
            c["atr"] = 0.5
            c["signal_state"]["entry_price"] = 10.0
            open_batch.append(c)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=open_batch, now_epoch=2000.0) == 5
        await dispatcher.flush()

        # Make SLOT1USDT a free_roll winner (+2.0 ATR), SLOT2..5 weak EV <= 0.05 in developing
        # At t=2000 + 7300 (>= 2h), SLOT2USDT is weakest (ev=-0.02, lcb=-0.10)
        update_batch = []
        for i in range(1, 6):
            u = _make_coin(f"SLOT{i}USDT", rank=i, is_actionable=True, transition="steady")
            if i == 1:
                u["price"] = 11.0  # free_roll winner (ev also weak to prove protection!)
                u["signal_state"]["smoothed_ev"] = -0.10
                u["signal_state"]["smoothed_ev_lcb"] = -0.20
            else:
                u["price"] = 10.05
                u["signal_state"]["smoothed_ev"] = -0.02 if i == 2 else 0.25
                u["signal_state"]["smoothed_ev_lcb"] = -0.10 if i == 2 else 0.12
            update_batch.append(u)

        # Fresh #1 leader with ev_lcb=0.14 (>= 0.08) arrives -> MUST rotate SLOT2USDT (never SLOT1USDT!)
        incoming = _make_coin("FRESHUSDT", rank=1, is_actionable=True, transition="entered")
        incoming["price"] = 20.0
        incoming["atr"] = 1.0
        incoming["signal_state"]["entry_price"] = 20.0
        incoming["signal_state"]["smoothed_ev_lcb"] = 0.14
        incoming["quant"]["ev_lcb"] = 0.14

        queued = dispatcher.enqueue_transitions(
            market="crypto",
            timeframe="1h",
            coins=[*update_batch, incoming],
            now_epoch=2000.0 + 7300.0,
        )
        await dispatcher.flush()
        assert queued == 2  # 1 rotation exit + 1 fresh entry

        active_syms = {p["symbol"] for p in dispatcher.get_history()["active_positions"]}
        assert "FRESHUSDT" in active_syms
        assert "SLOT1USDT" in active_syms  # winner NEVER rotated!
        assert "SLOT2USDT" not in active_syms
        assert len(active_syms) == 5

        rot_msg = next(p for p in sent_payloads[5:] if "SLOT ROTATED" in p["text"])
        assert "SLOT2USDT" in rot_msg["text"]
        assert "تبديل لفرصة أقوى" in rot_msg["text"]
        assert rot_msg["reply_to_message_id"] == 1202
        await dispatcher.close()


def test_compute_technical_features_attaches_swing_levels_from_cached_bars():
    from screener_intelligence import compute_technical_features_from_bars

    bars = []
    for i in range(40):
        base = 100.0 + math.sin(i * 0.3) * 2.0
        bars.append(
            {
                "timestamp": float(1_700_000_000_000 + i * 3_600_000),
                "open": base,
                "high": base + (5.0 if i == 30 else 0.8),
                "low": base - (6.0 if i == 35 else 0.8),
                "close": base + 0.1,
                "volume": 1000.0,
            }
        )
    feats = compute_technical_features_from_bars(bars)
    assert feats is not None
    expected_low = min(b["low"] for b in bars[-16:])
    expected_high = max(b["high"] for b in bars[-16:])
    assert feats["swing_low"] == pytest.approx(expected_low)
    assert feats["swing_high"] == pytest.approx(expected_high)
    assert feats["atr_pct"] > 0.0
