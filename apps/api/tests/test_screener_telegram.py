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

        # Opposite-direction FLIP alerts immediately
        sol_flip = _make_coin("SOLUSDT", transition="flipped", direction="short", is_actionable=True, rank=1)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[sol_flip], now_epoch=1300.0) == 1

        # Duplicate confirmed short within cooldown is blocked
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[sol_flip], now_epoch=1400.0) == 0
        assert dispatcher.skipped_cooldown_count == 2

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
        assert body["min_confluence"] == "fuel"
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
        for reason_key in (
            "cold_boot",
            "timeframe",
            "transition",
            "direction",
            "chop",
            "extended",
            "rank",
            "confluence",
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
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_payloads)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)

        # Warmup scan
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        # Entry scan: BERAUSDT LONG @ 5.0000
        entry_coin = _make_coin("BERAUSDT", transition="entered", direction="long", is_actionable=True, rank=1)
        entry_coin["price"] = 5.0
        entry_coin["signal_state"]["entry_price"] = 5.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[entry_coin], now_epoch=2000.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 1

        # Exit scan 1h 24m (5040s) later @ 5.5000 (+10.00%)
        exit_coin = _make_coin("BERAUSDT", transition="exited", direction="neutral", is_actionable=False, rank=None)
        exit_coin["price"] = 5.5
        exit_coin["signal_state"]["entry_price"] = None
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[exit_coin], now_epoch=7040.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 0

        # Next scan repeating exited state must NOT double-fire
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[exit_coin], now_epoch=7100.0) == 0

        # Short entry -> negative exit Δ% check (short @ 10.000 -> exit @ 10.500 = -5.00%)
        short_entry = _make_coin("SOLUSDT", transition="entered", direction="short", is_actionable=True, rank=1)
        short_entry["price"] = 10.0
        short_entry["signal_state"]["entry_price"] = 10.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[short_entry], now_epoch=7200.0) == 1

        short_exit = _make_coin("SOLUSDT", transition="exited", direction="neutral", is_actionable=False, rank=None)
        short_exit["price"] = 10.5
        short_exit["signal_state"]["entry_price"] = None
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[short_exit], now_epoch=7500.0) == 1

        await dispatcher.flush()
        assert len(sent_payloads) == 4

        long_exit_msg = sent_payloads[1]
        assert "⚪ <b>EXIT | BERAUSDT (1h)</b>" in long_exit_msg["text"]
        assert "خروج من الإشارة" in long_exit_msg["text"]
        assert "▲ LONG" in long_exit_msg["text"]
        assert "Signal Exited" in long_exit_msg["text"]
        assert "انتهاء الإشارة" in long_exit_msg["text"]
        assert "$5.0000 → $5.5000" in long_exit_msg["text"]
        assert "+10.00%" in long_exit_msg["text"]
        assert "1h 24m" in long_exit_msg["text"]
        assert long_exit_msg["reply_markup"]["inline_keyboard"][0][0]["url"].startswith("https://mersadx.com/chart?symbol=")
        assert long_exit_msg["reply_markup"]["inline_keyboard"][0][1]["url"] == "https://mersadx.com/screener"

        short_exit_msg = sent_payloads[3]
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
        assert "Flipped to Short" in sent_texts[1]
        assert "انقلاب إلى بيع" in sent_texts[1]
        assert "$4.0000 → $4.2000" in sent_texts[1]
        assert "+5.00%" in sent_texts[1]
        assert "30m" in sent_texts[1]
        await dispatcher.close()


@pytest.mark.asyncio
async def test_partial_scan_safety_and_case_c_fallback_exit(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100303", TELEGRAM_ALERT_EXITS="true")
    sent_texts: List[str] = []

    def handler(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content.decode("utf-8"))
        sent_texts.append(body["text"])
        return httpx.Response(200, json={"ok": True, "result": {"message_id": len(sent_texts)}})

    async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as client:
        dispatcher = TelegramDispatcher(http_client=client, allow_in_pytest=True, min_interval_sec=0.0)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[], now_epoch=1000.0) == 0

        btc_entry = _make_coin("BTCUSDT", transition="entered", direction="long", is_actionable=True, rank=1)
        btc_entry["price"] = 90000.0
        btc_entry["signal_state"]["entry_price"] = 90000.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[btc_entry], now_epoch=2000.0) == 1

        # Partial scan omitting BTCUSDT must NOT trigger an exit
        other_coin = _make_coin("ETHUSDT", transition="steady", direction="neutral", is_actionable=False, rank=None)
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[other_coin], now_epoch=2100.0) == 0
        assert dispatcher.get_status()["tracked_positions_count"] == 1

        # Case C: BTCUSDT IS present with transition="steady" but is_actionable=False & neutral
        btc_gone = _make_coin("BTCUSDT", transition="steady", direction="neutral", is_actionable=False, rank=None)
        btc_gone["price"] = 89100.0
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[btc_gone], now_epoch=2600.0) == 1
        assert dispatcher.get_status()["tracked_positions_count"] == 0

        await dispatcher.flush()
        assert len(sent_texts) == 2
        assert "⚪ <b>EXIT | BTCUSDT (1h)</b>" in sent_texts[1]
        assert "-1.00%" in sent_texts[1]
        await dispatcher.close()


@pytest.mark.asyncio
async def test_alert_exits_toggle_off_suppresses_exits_and_reports_status(monkeypatch: pytest.MonkeyPatch):
    _configure_env(monkeypatch, TELEGRAM_CHAT_ID="-100304", TELEGRAM_ALERT_EXITS="false")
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
    assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[entry], now_epoch=2000.0) == 1
    assert dispatcher.get_status()["tracked_positions_count"] == 1

    exited = _make_coin("LINKUSDT", transition="exited", direction="neutral", is_actionable=False, rank=None)
    assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[exited], now_epoch=2600.0) == 0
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

        # Scan 2 (live poll with extra_symbols!) — MUST NOT be blocked by cleaned_extras!
        await engine.scan_market(timeframe="1h", limit=500, market="crypto", extra_symbols=["BTCUSDT", "ETHUSDT"])
        # Scan 3 confirms 2-scan entry streak in score_cross_section() -> transition="entered"
        res3 = await engine.scan_market(timeframe="1h", limit=500, market="crypto", extra_symbols=["BTCUSDT", "ETHUSDT"])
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

        # Delivered exit 1h 30m (5400s) later @ 44.0 (+10.0%)
        exit_coin = _make_coin("AVAXUSDT", transition="exited", direction="neutral", is_actionable=False, rank=None)
        exit_coin["price"] = 44.0
        exit_coin["signal_state"]["entry_price"] = None
        assert dispatcher.enqueue_transitions(market="crypto", timeframe="1h", coins=[exit_coin], now_epoch=7400.0) == 1
        await dispatcher.flush()

        r2 = tc.get("/api/screener/telegram/history?limit=50")
        assert r2.status_code == 200
        assert secret_token not in r2.text
        assert secret_chat not in r2.text
        d2 = r2.json()
        assert len(d2["active_positions"]) == 0
        assert len(d2["items"]) == 2
        # Newest first: exit then entry; failed FAILUSDT absent
        x_item = d2["items"][0]
        assert x_item["event_type"] == "exit"
        assert x_item["symbol"] == "AVAXUSDT"
        assert x_item["setup_rank"] is None
        assert x_item["entry_price"] == 40.0
        assert x_item["exit_price"] == 44.0
        assert x_item["delta_pct"] == 10.0
        assert x_item["hold_duration"] == "1h 30m"
        assert all(it["symbol"] != "FAILUSDT" for it in d2["items"])
        await dispatcher.close()

