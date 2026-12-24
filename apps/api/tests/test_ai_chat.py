"""Tests for Phase F2 backend endpoint: POST /api/v1/ai/chat."""

from __future__ import annotations

import json
import logging
from unittest.mock import AsyncMock, patch

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient

import main
import ai_chat
from main import app, require_active_user


@pytest.fixture
def auth_token():
    return {
        "sub": "f2-user-1",
        "email": "trader@mersadx.test",
        "role": "authenticated",
        "aud": "authenticated",
    }


@pytest.fixture
def auth_override(auth_token):
    app.dependency_overrides[require_active_user] = lambda: auth_token
    main.AI_RATE_BUCKETS.clear()
    main._FALLBACK_QUOTA_USED.clear()
    yield auth_token
    app.dependency_overrides.pop(require_active_user, None)
    main.AI_RATE_BUCKETS.clear()
    main._FALLBACK_QUOTA_USED.clear()


@pytest.mark.asyncio
async def test_ai_chat_requires_auth():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post("/api/v1/ai/chat", json={"message": "hello"})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_ai_chat_success_and_quota_deduction(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "Gold is near key support.",
        "disclaimer": None,
        "actions": [{"type": "set_symbol", "params": {"symbol": "XAUUSD"}}],
        "citations": [],
        "script_payload": None,
        "confirmation_required": None,
    })

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={"message": "switch to gold", "locale": "en", "route": "/chart"},
            )

    assert resp.status_code == 200
    data = resp.json()
    assert data["reply"] == "Gold is near key support."
    assert data["actions"][0]["type"] == "set_symbol"
    assert data["quota_remaining"] == 9
    assert data["provider"]


@pytest.mark.asyncio
async def test_ai_chat_refunds_quota_on_llm_error(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.side_effect = HTTPException(status_code=502, detail="upstream down")

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={"message": "hello", "locale": "en"},
            )

    assert resp.status_code == 502
    assert main._FALLBACK_QUOTA_USED.get((main._today_quota_key(), auth_override["sub"]), 0) == 0


@pytest.mark.asyncio
async def test_ai_chat_refunds_quota_on_unparseable_json(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = "totally not json output!!!"

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={"message": "give me status", "locale": "en"},
            )

    assert resp.status_code == 502
    assert main._FALLBACK_QUOTA_USED.get((main._today_quota_key(), auth_override["sub"]), 0) == 0


@pytest.mark.asyncio
async def test_ai_chat_news_macro_grounding_and_citation_sanitization(auth_override):
    mock_news = {
        "articles": [
            {
                "title": "Fed holds rates steady amid cooling CPI",
                "source": "Reuters",
                "publishedAt": "2026-12-20T18:00:00Z",
                "summary": "The Federal Reserve kept benchmark rates unchanged as inflation eased.",
                "url": "https://example.com/fed-holds",
            }
        ]
    }
    mock_calendar = {
        "events": [
            {
                "id": "ff-1",
                "currency": "USD",
                "titleEn": "FOMC Rate Decision",
                "titleAr": "قرار الفائدة الفيدرالي",
                "impact": "high",
                "dateMs": 1797796800000,
                "forecast": "4.25%",
                "previous": "4.25%",
                "actual": "4.25%",
            }
        ]
    }

    mock_provider = AsyncMock()
    mock_provider.name = "gemini"
    mock_provider.generate.return_value = json.dumps({
        "reply": "Based on Reuters (2026-12-20), the Fed held rates steady.",
        "actions": [],
        "citations": [
            {
                "title": "Fed holds rates steady amid cooling CPI",
                "source": "SpoofedSource",
                "published_at": "1999-01-01T00:00:00Z",
                "url": "https://example.com/fed-holds",
                "kind": "news",
            },
            {
                "title": "Fabricated headline that does not exist",
                "source": "FakeNews",
                "published_at": "2026-12-24T00:00:00Z",
                "url": "https://evil.example/fake",
                "kind": "news",
            },
        ],
    })

    with (
        patch("ai_chat.fetch_aggregated_news", new_callable=AsyncMock, return_value=mock_news) as news_fn,
        patch("ai_chat.market_calendar", new_callable=AsyncMock, return_value=mock_calendar) as cal_fn,
        patch("main.get_llm_provider", return_value=mock_provider),
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={"message": "ما آخر أخبار الفيدرالي والتضخم CPI؟", "locale": "ar", "symbol": "XAUUSD"},
            )

    assert resp.status_code == 200
    assert news_fn.await_count == 1
    assert cal_fn.await_count == 1

    # Verify prompt included grounded items with ISO date and anti-hallucination rule
    sys_prompt, usr_prompt = mock_provider.generate.call_args.args[:2]
    assert "GROUNDED_ITEMS" in sys_prompt
    assert "2026-12-20T18:00:00Z" in usr_prompt
    assert "قرار الفائدة الفيدرالي" in usr_prompt

    data = resp.json()
    # Hallucinated citation dropped; matched citation has authoritative source & date restored
    assert len(data["citations"]) == 1
    assert data["citations"][0]["source"] == "Reuters"
    assert data["citations"][0]["published_at"] == "2026-12-20T18:00:00Z"
    assert data["citations"][0]["url"] == "https://example.com/fed-holds"


@pytest.mark.asyncio
async def test_ai_chat_chart_snapshot_enforces_disclaimer_and_two_scenarios(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "Bullish scenario above 2650 target 2680 (inv 2635). Bearish scenario below 2635 target 2600 (inv 2655).",
        "actions": [{"type": "auto_draw_analysis", "params": {}}],
        # Intentionally omit disclaimer to verify server guard adds it
    })

    snap = {
        "symbol": "XAUUSD",
        "timeframe": "4h",
        "lastPrice": 2645.5,
        "bias": "bullish",
        "confidence": 72,
        "trend": "bullish",
        "topLevels": [{"kind": "SR", "price": 2650, "label": "Res"}],
        "liquidity": [],
        "consensusSummary": {"bullVotes": 8, "bearVotes": 3, "neutralVotes": 4},
        "bullCase": {"trigger": 2650, "target": 2680, "invalidation": 2635},
        "bearCase": {"trigger": 2635, "target": 2600, "invalidation": 2655},
        "activeIndicators": ["RSI"],
    }

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "حلل الشارت وارسم المستويات",
                    "locale": "ar",
                    "route": "/chart",
                    "symbol": "XAUUSD",
                    "timeframe": "4h",
                    "chart_snapshot": snap,
                },
            )

    assert resp.status_code == 200
    sys_prompt = mock_provider.generate.call_args.args[0]
    assert "2 balanced educational scenarios" in sys_prompt
    data = resp.json()
    assert data["disclaimer"] == ai_chat.DEFAULT_DISCLAIMER_AR
    assert data["actions"][0]["type"] == "auto_draw_analysis"


@pytest.mark.asyncio
async def test_ai_chat_script_repair_skips_quota_and_caps_attempts(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "Fixed syntax error.",
        "script_payload": {
            "title": "Fixed RSI",
            "language": "mersadscript",
            "code": 'indicator "Fixed RSI" pane\nlet r = rsi(close, 14)\ndraw r name "RSI" color sky',
            "overlay": False,
            "auto_run": True,
            "auto_add_to_chart": True,
        },
    })

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            bad0 = await client.post(
                "/api/v1/ai/chat",
                json={"message": "fix", "mode": "script_repair", "repair_attempt": 0},
            )
            assert bad0.status_code == 400

            bad3 = await client.post(
                "/api/v1/ai/chat",
                json={"message": "fix", "mode": "script_repair", "repair_attempt": 3},
            )
            assert bad3.status_code == 422

            ok1 = await client.post(
                "/api/v1/ai/chat",
                json={"message": "fix line 2", "mode": "script_repair", "repair_attempt": 1},
            )
            assert ok1.status_code == 200
            assert ok1.json()["script_payload"]["language"] == "mersadscript"
            assert ok1.json()["quota_remaining"] == 10

    assert main._FALLBACK_QUOTA_USED.get((main._today_quota_key(), auth_override["sub"]), 0) == 0


@pytest.mark.asyncio
async def test_ai_chat_byok_skips_quota_and_never_logs_key(auth_override, caplog):
    secret_key = "sk-byok-super-secret-value-98765"
    mock_byok_provider = AsyncMock()
    mock_byok_provider.name = "openrouter"
    mock_byok_provider.generate.return_value = json.dumps({
        "reply": "BYOK reply ok.",
        "actions": [],
    })

    with (
        patch("ai_chat.build_free_llm_router", return_value=mock_byok_provider) as router_fn,
        caplog.at_level(logging.DEBUG),
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            bad = await client.post(
                "/api/v1/ai/chat",
                json={"message": "hi"},
                headers={"X-MersadX-BYOK-Provider": "unknown", "X-MersadX-BYOK-Key": secret_key},
            )
            assert bad.status_code == 400

            resp = await client.post(
                "/api/v1/ai/chat",
                json={"message": "hi via byok", "locale": "en"},
                headers={"X-MersadX-BYOK-Provider": "openrouter", "X-MersadX-BYOK-Key": secret_key},
            )

    assert resp.status_code == 200
    assert resp.json()["provider"] == "openrouter"
    assert resp.json()["quota_remaining"] == 10
    assert main._FALLBACK_QUOTA_USED.get((main._today_quota_key(), auth_override["sub"]), 0) == 0
    router_fn.assert_called_once_with(
        groq_api_key="",
        gemini_api_key="",
        openrouter_api_key=secret_key,
    )
    assert secret_key not in caplog.text
    assert secret_key not in resp.text


@pytest.mark.asyncio
async def test_ai_chat_rate_limit_enforced(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({"reply": "ok"})

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            statuses = []
            for _ in range(21):
                r = await client.post(
                    "/api/v1/ai/chat",
                    json={"message": "fix", "mode": "script_repair", "repair_attempt": 1},
                )
                statuses.append(r.status_code)

    assert statuses[:20] == [200] * 20
    assert statuses[20] == 429


@pytest.mark.asyncio
async def test_ai_chat_preserves_drawings_visibility_and_open_panel_actions(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "Done.",
        "actions": [
            {
                "type": "toggle_drawings_visibility",
                "target_anchor": "drawing-rail-visibility-btn",
                "label_ar": "إخفاء الرسومات",
                "label_en": "Hide drawings",
                "params": {"visible": False},
            },
            {
                "type": "open_panel",
                "target_anchor": "right-rail-tab-news",
                "label_ar": "فتح الأخبار",
                "label_en": "Open news",
                "params": {"panel": "news"},
            },
        ],
    })

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={"message": "hide drawings and open news", "locale": "en"},
            )

    assert resp.status_code == 200
    actions = resp.json()["actions"]
    assert len(actions) == 2
    assert actions[0]["type"] == "toggle_drawings_visibility"
    assert actions[0]["label_en"] == "Hide drawings"
    assert actions[1]["type"] == "open_panel"
    assert actions[1]["params"]["panel"] == "news"


def test_resolve_news_query_prefers_prompt_topic_over_chart_symbol():
    req_gold = ai_chat.AIChatRequest(
        message="أخبار الذهب اليوم",
        locale="ar",
        symbol="BTCUSDT",
    )
    assert ai_chat._resolve_news_query(req_gold) == "XAUUSD"

    req_fed = ai_chat.AIChatRequest(
        message="What happened with the Fed rates?",
        locale="en",
        symbol="BTCUSDT",
    )
    assert ai_chat._resolve_news_query(req_fed) == "macro"

    req_fallback = ai_chat.AIChatRequest(
        message="any breaking updates?",
        locale="en",
        symbol="ETHUSDT",
    )
    assert ai_chat._resolve_news_query(req_fallback) == "ETHUSDT"
