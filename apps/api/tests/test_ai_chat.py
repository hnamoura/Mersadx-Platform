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

    req_unknown = ai_chat.AIChatRequest(
        message="أخبار عن عملة غير موجودة XYZFAKE999",
        locale="ar",
        symbol="BTCUSDT",
    )
    assert ai_chat._resolve_news_query(req_unknown) == "XYZFAKE999"


def test_crypto_alias_normalization_keeps_fx_metals_equities():
    assert ai_chat.normalize_crypto_symbol("BTC") == "BTCUSDT"
    assert ai_chat.normalize_crypto_symbol("BTCUSD") == "BTCUSDT"
    assert ai_chat.normalize_crypto_symbol("BTC-USD") == "BTCUSDT"
    assert ai_chat.normalize_crypto_symbol("eth") == "ETHUSDT"
    assert ai_chat.normalize_crypto_symbol("ETHUSD") == "ETHUSDT"
    assert ai_chat.normalize_crypto_symbol("SOL") == "SOLUSDT"
    assert ai_chat.normalize_crypto_symbol("SOLUSD") == "SOLUSDT"
    # FX, metals, oil, equities must stay untouched
    assert ai_chat.normalize_crypto_symbol("XAUUSD") == "XAUUSD"
    assert ai_chat.normalize_crypto_symbol("XAGUSD") == "XAGUSD"
    assert ai_chat.normalize_crypto_symbol("EURUSD") == "EURUSD"
    assert ai_chat.normalize_crypto_symbol("USOIL") == "USOIL"
    assert ai_chat.normalize_crypto_symbol("2222.SR") == "2222.SR"
    assert ai_chat.normalize_crypto_symbol("AAPL") == "AAPL"


@pytest.mark.asyncio
async def test_ai_chat_normalizes_btcusd_actions_and_nav_query(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "Opening BTCUSDT 1h and waiting for live candles.",
        "actions": [
            {"type": "navigate", "params": {"path": "/chart?symbol=BTCUSD&interval=1h"}},
            {"type": "set_symbol", "params": {"symbol": "BTCUSD"}},
            {"type": "set_timeframe", "params": {"timeframe": "1h"}},
            {"type": "auto_draw_analysis", "params": {"symbol": "BTC-USD", "timeframe": "1h"}},
        ],
    })

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "افتح البيتكوين ساعة وحلل الشارت وارسم المستويات",
                    "locale": "ar",
                    "route": "/screener",
                    "symbol": "BTCUSD",
                },
            )

    assert resp.status_code == 200
    actions = resp.json()["actions"]
    assert actions[0]["params"]["path"] == "/chart?symbol=BTCUSDT&interval=1h"
    assert actions[1]["params"]["symbol"] == "BTCUSDT"
    assert actions[3]["params"]["symbol"] == "BTCUSDT"


@pytest.mark.asyncio
async def test_ai_chat_sanitizes_internal_token_leaks_and_injects_handoff(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "I cannot analyze without CHART_SNAPSHOT. Please upload a screenshot of the chart so I can read GROUNDED_ITEMS and script_payload.",
        "actions": [],
    })

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "open gold 4h, read the chart, draw levels and give 2 scenarios",
                    "locale": "en",
                    "route": "/journal",
                },
            )

    assert resp.status_code == 200
    data = resp.json()
    for leaked in ("CHART_SNAPSHOT", "GROUNDED_ITEMS", "script_payload", "screenshot"):
        assert leaked not in data["reply"]
    action_types = [a["type"] for a in data["actions"]]
    assert "navigate" in action_types
    assert "set_symbol" in action_types
    assert "set_timeframe" in action_types
    assert "auto_draw_analysis" in action_types
    sym_action = next(a for a in data["actions"] if a["type"] == "set_symbol")
    assert sym_action["params"]["symbol"] == "XAUUSD"
    tf_action = next(a for a in data["actions"] if a["type"] == "set_timeframe")
    assert tf_action["params"]["timeframe"] == "4h"


@pytest.mark.asyncio
async def test_ai_chat_chart_followup_does_not_double_charge_quota(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "Bullish above 95000 target 97000 inv 94000. Bearish below 94000 target 91500 inv 95500.",
        "actions": [],
    })

    snap = {
        "symbol": "BTCUSDT",
        "timeframe": "1h",
        "lastPrice": 94800,
        "bias": "bullish",
        "confidence": 68,
        "trend": "bullish",
        "topLevels": [{"kind": "SR", "price": 95000, "label": "Res"}],
        "liquidity": [],
        "consensusSummary": {"bullVotes": 7, "bearVotes": 4, "neutralVotes": 4},
        "bullCase": {"trigger": 95000, "target": 97000, "invalidation": 94000},
        "bearCase": {"trigger": 94000, "target": 91500, "invalidation": 95500},
        "activeIndicators": [],
    }

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "افتح البيتكوين ساعة وحلل الشارت وارسم المستويات",
                    "locale": "ar",
                    "route": "/chart",
                    "symbol": "BTCUSDT",
                    "timeframe": "1h",
                    "chart_snapshot": snap,
                    "mode": "chart_followup",
                },
            )

    assert resp.status_code == 200
    data = resp.json()
    assert data["quota_remaining"] == 10
    assert main._FALLBACK_QUOTA_USED.get((main._today_quota_key(), auth_override["sub"]), 0) == 0
    assert data["disclaimer"] == ai_chat.DEFAULT_DISCLAIMER_AR


@pytest.mark.asyncio
async def test_ai_chat_extracts_fenced_mersadscript_and_js_wasm_when_payload_missing(auth_override):
    ms_code = 'indicator "EMA 9 21" overlay\nlet f = ema(close, 9)\nlet s = ema(close, 21)\ndraw f name "F" color sky\ndraw s name "S" color amber'
    js_code = "function calculate(ctx) {\n  const c = ctx.candles.map(x => x.close);\n  return { series: [{ name: 'BB', values: c }], markers: [], alerts: [] };\n}"

    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.side_effect = [
        json.dumps({
            "reply": f"Here is your indicator:\n```mersadscript\n{ms_code}\n```",
            "actions": [],
            "script_payload": None,
        }),
        json.dumps({
            "reply": f"إليك مؤشر بولنجر باند:\n```javascript\n{js_code}\n```",
            "actions": [],
            "script_payload": None,
        }),
    ]

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r1 = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "اكتب مؤشر EMA 9 و 21 بلغة MersadScript وشغله على الشارت",
                    "locale": "ar",
                    "route": "/screener",
                },
            )
            r2 = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "اكتب مؤشر بولنجر باند بلغة JS WASM وشغله",
                    "locale": "ar",
                    "route": "/screener",
                },
            )

    assert r1.status_code == 200
    d1 = r1.json()
    assert d1["script_payload"]["language"] == "mersadscript"
    assert d1["script_payload"]["title"] == "EMA 9 21"
    assert d1["script_payload"]["auto_run"] is True
    assert d1["script_payload"]["auto_add_to_chart"] is True
    assert "```" not in d1["reply"]
    assert any(a["type"] == "open_script_editor" for a in d1["actions"])

    assert r2.status_code == 200
    d2 = r2.json()
    assert d2["script_payload"]["language"] == "js_wasm"
    assert "function calculate" in d2["script_payload"]["code"]
    assert "```" not in d2["reply"]
    assert any(a["type"] == "open_script_editor" for a in d2["actions"])


@pytest.mark.asyncio
async def test_ai_chat_unknown_news_ticker_never_fabricates_citations(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "لا توجد أخبار مطابقة لـ XYZFAKE999 على خلاصات مرصاد حالياً.",
        "actions": [],
        "citations": [
            {
                "title": "XYZFAKE999 moons 500%!",
                "source": "FakeWire",
                "published_at": "2026-12-25T00:00:00Z",
                "url": "https://fake.example/xyz",
                "kind": "news",
            }
        ],
    })

    with (
        patch("ai_chat.fetch_aggregated_news", new_callable=AsyncMock, return_value={"articles": []}) as news_fn,
        patch("ai_chat.market_calendar", new_callable=AsyncMock, return_value={"events": []}),
        patch("main.get_llm_provider", return_value=mock_provider),
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "أخبار عن عملة غير موجودة XYZFAKE999",
                    "locale": "ar",
                    "symbol": "BTCUSDT",
                },
            )

    assert resp.status_code == 200
    assert news_fn.call_args.kwargs.get("query") == "XYZFAKE999"
    assert resp.json()["citations"] == []


@pytest.mark.asyncio
async def test_ai_chat_single_language_handoff_ar_and_en(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.side_effect = [
        json.dumps({
            "reply": "جارٍ فتح مخطط BTCUSDT على الإطار الزمني 1h، وسأنتظر ظهور الشموع الحية. Opening BTCUSDT chart on 1h and waiting for live candles to analyze.",
            "actions": [
                {"type": "auto_draw_analysis", "params": {"ticker": "BTCUSD", "interval": "1 ساعة"}},
                {"type": "set_timeframe", "params": {"interval": "60"}},
                {"type": "set_symbol", "params": {"ticker": "BTC"}},
            ],
        }),
        json.dumps({
            "reply": "Opening BTCUSDT on 1h and waiting for live candles. جارٍ فتح مخطط البيتكوين ساعة.",
            "actions": [
                {"type": "set_symbol", "params": {"symbol": "BTCUSDT"}},
                {"type": "set_timeframe", "params": {"timeframe": "240"}},
                {"type": "auto_draw_analysis", "params": {"symbol": "BTCUSDT", "timeframe": "4 ساعات"}},
            ],
        }),
    ]

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_ar = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "افتح البيتكوين ساعه واحلل الشارت وارسم المستويات",
                    "locale": "ar",
                    "route": "/chart",
                    "symbol": "BTCUSDT",
                    "timeframe": "1s",
                },
            )
            r_en = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "open bitcoin 1h and analyze",
                    "locale": "en",
                    "route": "/chart",
                    "symbol": "BTCUSDT",
                    "timeframe": "1s",
                },
            )

    assert r_ar.status_code == 200
    d_ar = r_ar.json()
    assert "جارٍ فتح" in d_ar["reply"]
    assert "Opening BTCUSDT" not in d_ar["reply"]
    assert "waiting for live candles" not in d_ar["reply"]
    ar_tf = next(a for a in d_ar["actions"] if a["type"] == "set_timeframe")
    assert ar_tf["params"]["timeframe"] == "1h"
    ar_sym = next(a for a in d_ar["actions"] if a["type"] == "set_symbol")
    assert ar_sym["params"]["symbol"] == "BTCUSDT"
    ar_draw = next(a for a in d_ar["actions"] if a["type"] == "auto_draw_analysis")
    assert ar_draw["params"]["symbol"] == "BTCUSDT"
    assert ar_draw["params"]["timeframe"] == "1h"

    assert r_en.status_code == 200
    d_en = r_en.json()
    assert "Opening BTCUSDT" in d_en["reply"]
    assert "جارٍ" not in d_en["reply"]
    assert "البيتكوين" not in d_en["reply"]
    en_tf = next(a for a in d_en["actions"] if a["type"] == "set_timeframe")
    assert en_tf["params"]["timeframe"] == "4h"
    en_draw = next(a for a in d_en["actions"] if a["type"] == "auto_draw_analysis")
    assert en_draw["params"]["timeframe"] == "4h"


@pytest.mark.asyncio
async def test_ai_transcribe_requires_auth():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/ai/transcribe",
            files={"file": ("voice.webm", b"fake-audio-bytes", "audio/webm")},
            data={"locale": "ar"},
        )
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_ai_transcribe_missing_groq_key_returns_503(auth_override, monkeypatch):
    monkeypatch.setattr(main, "GROQ_API_KEY", "")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/ai/transcribe",
            files={"file": ("voice.webm", b"fake-audio", "audio/webm")},
            data={"locale": "ar"},
        )
    assert resp.status_code == 503


@pytest.mark.asyncio
async def test_ai_transcribe_rejects_oversized_and_empty_audio(auth_override, monkeypatch):
    monkeypatch.setattr(main, "GROQ_API_KEY", "gsk-test-key-123456")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        empty_resp = await client.post(
            "/api/v1/ai/transcribe",
            files={"file": ("voice.webm", b"", "audio/webm")},
            data={"locale": "ar"},
        )
        assert empty_resp.status_code == 400

        too_big = b"x" * (ai_chat.MAX_AUDIO_UPLOAD_BYTES + 1)
        big_resp = await client.post(
            "/api/v1/ai/transcribe",
            files={"file": ("voice.webm", too_big, "audio/webm")},
            data={"locale": "ar"},
        )
        assert big_resp.status_code == 413


@pytest.mark.asyncio
async def test_ai_transcribe_calls_groq_whisper_without_deducting_quota(auth_override, monkeypatch):
    monkeypatch.setattr(main, "GROQ_API_KEY", "gsk-test-whisper-key")
    captured = {}

    class FakeResp:
        status_code = 200

        def json(self):
            return {"text": "  افتح البيتكوين   ساعة وحلل الشارت  "}

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, headers=None, data=None, files=None):
            captured["url"] = url
            captured["headers"] = headers
            captured["data"] = data
            captured["files"] = files
            return FakeResp()

    with patch("ai_chat.httpx.AsyncClient", FakeAsyncClient):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/transcribe",
                files={"file": ("voice.webm", b"webm-binary-payload", "audio/webm")},
                data={"locale": "ar"},
            )

    assert resp.status_code == 200
    body = resp.json()
    assert body == {
        "text": "افتح البيتكوين ساعة وحلل الشارت",
        "provider": "groq-whisper",
        "rejected_garble": False,
    }
    assert captured["url"] == "https://api.groq.com/openai/v1/audio/transcriptions"
    assert captured["headers"]["Authorization"] == "Bearer gsk-test-whisper-key"
    assert captured["data"]["model"] == "whisper-large-v3-turbo"
    assert captured["data"]["temperature"] == "0"
    assert captured["data"]["language"] == "ar"
    assert captured["data"]["response_format"] == "verbose_json"
    # Arabic glossary prompt MUST be 100% pure Arabic script (ZERO Latin letters)
    import re as _re
    assert not _re.search(r"[A-Za-z]", captured["data"]["prompt"])
    assert "مرصاد إكس" in captured["data"]["prompt"]
    assert "فوتبرنت" in captured["data"]["prompt"]
    assert "احذف جميع الرسومات من على الشارت" in captured["data"]["prompt"]
    assert "ارسم المستويات" in captured["data"]["prompt"]
    # Zero daily chat LLM quota deduction
    assert main._FALLBACK_QUOTA_USED.get((main._today_quota_key(), auth_override["sub"]), 0) == 0


@pytest.mark.asyncio
async def test_ai_chat_repairs_partial_handoff_with_missing_set_timeframe(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "جاري فتح مخطط BTCUSDT على الفاصل الزمني 1h، وسننتظر الشموع الحية لتحليل ورسم المستويات.",
        "actions": [
            # LLM emitted auto_draw_analysis WITHOUT set_timeframe and WITHOUT params.timeframe!
            {"type": "auto_draw_analysis", "params": {"symbol": "BTCUSDT"}},
        ],
    })

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "افتح البتكوين ساعة، وحلل الشارت، ورسم المستويات",
                    "locale": "ar",
                    "route": "/chart",
                    "symbol": "BTCUSDT",
                    "timeframe": "1s",
                },
            )

    assert resp.status_code == 200
    actions = resp.json()["actions"]
    tf_act = next((a for a in actions if a["type"] == "set_timeframe"), None)
    assert tf_act is not None
    assert tf_act["params"]["timeframe"] == "1h"
    sym_act = next((a for a in actions if a["type"] == "set_symbol"), None)
    assert sym_act is not None
    assert sym_act["params"]["symbol"] == "BTCUSDT"
    draw_act = next(a for a in actions if a["type"] == "auto_draw_analysis")
    assert draw_act["params"]["symbol"] == "BTCUSDT"
    assert draw_act["params"]["timeframe"] == "1h"


@pytest.mark.asyncio
async def test_ai_transcribe_strips_trailing_send_command_when_requested(auth_override, monkeypatch):
    monkeypatch.setattr(main, "GROQ_API_KEY", "gsk-test-whisper-key")
    responses = iter([
        {"text": "افتح الذهب 4 ساعات أوكي أرسل"},
        {"text": "open gold 4h ok send"},
        {"text": "افتح الذهب 4 ساعات أوكي أرسل"},
    ])

    class FakeResp:
        status_code = 200

        def __init__(self, data):
            self._data = data

        def json(self):
            return self._data

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, *args, **kwargs):
            return FakeResp(next(responses))

    with patch("ai_chat.httpx.AsyncClient", FakeAsyncClient):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_ar = await client.post(
                "/api/v1/ai/transcribe",
                files={"file": ("voice.webm", b"bytes", "audio/webm")},
                data={"locale": "ar", "strip_send_command": "true"},
            )
            r_en = await client.post(
                "/api/v1/ai/transcribe",
                files={"file": ("voice.webm", b"bytes", "audio/webm")},
                data={"locale": "en", "strip_send_command": "true"},
            )
            r_raw = await client.post(
                "/api/v1/ai/transcribe",
                files={"file": ("voice.webm", b"bytes", "audio/webm")},
                data={"locale": "ar", "strip_send_command": "false"},
            )

    assert r_ar.status_code == 200
    assert r_ar.json()["text"] == "افتح الذهب 4 ساعات"
    assert r_en.status_code == 200
    assert r_en.json()["text"] == "open gold 4h"
    assert r_raw.status_code == 200
    assert r_raw.json()["text"] == "افتح الذهب 4 ساعات أوكي أرسل"


@pytest.mark.asyncio
async def test_ai_transcribe_verbose_json_filters_silent_hallucination_segments(auth_override, monkeypatch):
    monkeypatch.setattr(main, "GROQ_API_KEY", "gsk-test-whisper-key")
    payloads = iter([
        {
            "text": "افتح البتكوين ساعة ترجمة نانسي قنقر",
            "segments": [
                {"text": "افتح البتكوين ساعة", "no_speech_prob": 0.08, "avg_logprob": -0.25},
                {"text": "ترجمة نانسي قنقر", "no_speech_prob": 0.89, "avg_logprob": -0.7},
                {"text": "موسيقى", "no_speech_prob": 0.52, "avg_logprob": -1.35},
            ],
        },
        {
            # Fallback when segments are absent
            "text": "حلل الذهب 4 ساعات",
        },
    ])

    class FakeResp:
        status_code = 200

        def __init__(self, data):
            self._data = data

        def json(self):
            return self._data

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, *args, **kwargs):
            return FakeResp(next(payloads))

    with patch("ai_chat.httpx.AsyncClient", FakeAsyncClient):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_seg = await client.post(
                "/api/v1/ai/transcribe",
                files={"file": ("voice.webm", b"bytes", "audio/webm")},
                data={"locale": "ar"},
            )
            r_fallback = await client.post(
                "/api/v1/ai/transcribe",
                files={"file": ("voice.webm", b"bytes", "audio/webm")},
                data={"locale": "ar"},
            )

    assert r_seg.status_code == 200
    assert r_seg.json()["text"] == "افتح البتكوين ساعة"
    assert r_fallback.status_code == 200
    assert r_fallback.json()["text"] == "حلل الذهب 4 ساعات"


def test_clean_whisper_hallucinations_strips_known_ar_and_en_artifacts():
    assert (
        ai_chat._clean_whisper_hallucinations("افتح البتكوين ساعة ترجمة نانسي قنقر")
        == "افتح البتكوين ساعة"
    )
    assert (
        ai_chat._clean_whisper_hallucinations("حلل الشارت. شكراً للمشاهدة")
        == "حلل الشارت"
    )
    assert (
        ai_chat._clean_whisper_hallucinations("ارسم المستويات اشتركوا في القناة")
        == "ارسم المستويات"
    )
    assert (
        ai_chat._clean_whisper_hallucinations("Open gold 4h. Thanks for watching.")
        == "Open gold 4h"
    )
    assert (
        ai_chat._clean_whisper_hallucinations("ترجمة نانسي قنقر")
        == ""
    )
    assert (
        ai_chat._clean_whisper_hallucinations("موسيقى")
        == ""
    )
    assert (
        ai_chat._clean_whisper_hallucinations("Open BTCUSDT Subtitles by Amara.org")
        == "Open BTCUSDT"
    )
    assert (
        ai_chat._clean_whisper_hallucinations("افتح الذهب. ترجمة أحمد علي")
        == "افتح الذهب"
    )
    # Valid speech mentioning non-credit word stays intact
    assert (
        ai_chat._clean_whisper_hallucinations("افتح البتكوين ساعة وحلل الشارت")
        == "افتح البتكوين ساعة وحلل الشارت"
    )


def test_broadened_send_phrase_and_hallucination_pipeline():
    raw = "افتح البتكوين ساعة وحلل الشارت وارسم المستويات وكى أرسل ترجمة نانسي قنقر"
    cleaned = ai_chat._strip_trailing_send_command(ai_chat._clean_whisper_hallucinations(raw))
    assert cleaned == "افتح البتكوين ساعة وحلل الشارت وارسم المستويات"

    assert ai_chat._strip_trailing_send_command("افتح الذهب و أوكي إرسال") == "افتح الذهب"
    assert ai_chat._strip_trailing_send_command("حلل اليورو، وكي ارسل!") == "حلل اليورو"
    assert ai_chat._strip_trailing_send_command("افتح الفضة خلاص ابعت") == "افتح الفضة"
    assert ai_chat._strip_trailing_send_command("افتح النفط أوك أرسل.") == "افتح النفط"
    assert ai_chat._strip_trailing_send_command("open btc 1h, okay send.") == "open btc 1h"
    assert ai_chat._strip_trailing_send_command("analyze gold send it!") == "analyze gold"
    assert ai_chat._strip_trailing_send_command("explain book send") == "explain book send"


def test_whisper_stutter_collapse_and_arabic_garble_guard():
    # Stutter/repetition loop collapse (3+ consecutive repeats)
    assert ai_chat._clean_whisper_hallucinations("ihlif, ihlif, ihlif, ihlif, ihlif") == "ihlif"
    assert (
        ai_chat._clean_whisper_hallucinations(
            "Mér erum sumat minn alessja hard, ihlif, ihlif, ihlif, ihlif, ihlif, ihlif, ihlif"
        )
        == "Mér erum sumat minn alessja hard, ihlif"
    )
    assert ai_chat._clean_whisper_hallucinations("نعم نعم نعم نعم") == "نعم"

    # Arabic script sanity guard rejects Icelandic/Latin garble
    assert ai_chat._is_arabic_whisper_garble("Mér erum sumat minn alessja hard, ihlif") is True
    assert ai_chat._is_arabic_whisper_garble("ihlif") is True
    # Valid Arabic + ticker / timeframe passes untouched
    assert ai_chat._is_arabic_whisper_garble("افتح BTCUSDT ساعة") is False
    assert ai_chat._is_arabic_whisper_garble("حلل ETH و RSI على 4h") is False
    assert ai_chat._is_arabic_whisper_garble("احذف جميع الرسومات من على الشارت") is False
    assert ai_chat._is_arabic_whisper_garble("BTCUSDT 1h") is False


@pytest.mark.asyncio
async def test_ai_transcribe_rejects_icelandic_garble_in_arabic_mode(auth_override, monkeypatch):
    monkeypatch.setattr(main, "GROQ_API_KEY", "gsk-test-whisper-key")
    responses = iter([
        {"text": "Mér erum sumat minn alessja hard, ihlif, ihlif, ihlif, ihlif, ihlif, ihlif, ihlif"},
        {"text": "افتح BTCUSDT ساعة"},
    ])

    class FakeResp:
        status_code = 200

        def __init__(self, body):
            self._body = body

        def json(self):
            return self._body

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *args):
            return False

        async def post(self, url, headers=None, data=None, files=None):
            return FakeResp(next(responses))

    with patch("ai_chat.httpx.AsyncClient", FakeAsyncClient):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_garble = await client.post(
                "/api/v1/ai/transcribe",
                files={"file": ("voice.webm", b"webm-bytes", "audio/webm")},
                data={"locale": "ar"},
            )
            r_valid = await client.post(
                "/api/v1/ai/transcribe",
                files={"file": ("voice.webm", b"webm-bytes", "audio/webm")},
                data={"locale": "ar"},
            )

    assert r_garble.status_code == 200
    assert r_garble.json() == {"text": "", "provider": "groq-whisper", "rejected_garble": True}
    assert r_valid.status_code == 200
    assert r_valid.json() == {
        "text": "افتح BTCUSDT ساعة",
        "provider": "groq-whisper",
        "rejected_garble": False,
    }


# ── Phase F Upgrade: All 15 Canonical Schools + Hands-Free Actions + Zero-Bluff ──

_ALL_15_SCHOOL_PROMPTS = [
    ("elliott", "حلل بموجات إليوت", "analyze with elliott wave"),
    ("harmonic", "حلل الشارت بمدرسة الهارمونيك", "analyze harmonic pattern"),
    ("wyckoff", "حلل بمنهجية وايكوف", "analyze wyckoff"),
    ("patterns", "حلل النماذج الكلاسيكية", "analyze classical patterns"),
    ("price_action", "حلل بالبرايس أكشن", "analyze price action"),
    ("liquidity", "حلل بمدرسة السيولة", "analyze liquidity"),
    ("divergence", "حلل الدايفرجنس", "analyze divergence"),
    ("volume_profile", "حلل فوليوم بروفايل", "analyze volume profile"),
    ("mtf", "حلل الأطر الزمنية المتعددة", "analyze mtf"),
    ("regime", "حلل نظام السوق", "analyze market regime"),
    ("gann_cycles", "حلل بزوايا جان", "analyze gann cycles"),
    ("smc", "حلل بسمارت موني", "analyze smc"),
    ("ict", "حلل بمدرسة ICT", "analyze ict"),
    ("fibonacci", "حلل فيبوناتشي", "analyze fibonacci"),
    ("sr", "حلل الدعم والمقاومة", "analyze support and resistance"),
]


def test_canonical_15_school_count_matches_registry():
    assert len(ai_chat.CANONICAL_SCHOOLS) == 15
    assert len(_ALL_15_SCHOOL_PROMPTS) == 15
    assert {s for s, _, _ in _ALL_15_SCHOOL_PROMPTS} == set(ai_chat.CANONICAL_SCHOOLS)


@pytest.mark.parametrize("school_id,ar_prompt,en_prompt", _ALL_15_SCHOOL_PROMPTS)
def test_detect_school_request_all_15_ar_and_en(school_id, ar_prompt, en_prompt):
    ar_res = ai_chat.detect_school_request(ar_prompt)
    en_res = ai_chat.detect_school_request(en_prompt)
    assert school_id in (ar_res["schools"] or [])
    assert school_id in (en_res["schools"] or [])


def test_detect_school_combo_all_and_lookback():
    combo = ai_chat.detect_school_request("حلل بـ SMC والهارمونيك معاً على آخر 200 شمعة")
    assert "smc" in combo["schools"]
    assert "harmonic" in combo["schools"]
    assert combo["lookback"] == 200

    all_req = ai_chat.detect_school_request("ارجع للتحليل الشامل كل المدارس")
    assert all_req["schools"] == "all"


def test_stale_school_snapshot_triggers_mismatch_handoff():
    req = ai_chat.AIChatRequest(
        message="حلل الشارت بمدرسة الهارمونيك وارسم التحليل",
        locale="ar",
        route="/chart",
        symbol="BTCUSDT",
        timeframe="1h",
        chart_snapshot={
            "symbol": "BTCUSDT",
            "timeframe": "1h",
            "requestedSchools": list(ai_chat.CANONICAL_SCHOOLS),
        },
    )
    assert ai_chat._is_snapshot_mismatched(req) is True

    # Matching scoped snapshot is NOT mismatched
    scoped_req = req.model_copy(
        update={
            "chart_snapshot": {
                "symbol": "BTCUSDT",
                "timeframe": "1h",
                "requestedSchools": ["harmonic"],
            }
        }
    )
    assert ai_chat._is_snapshot_mismatched(scoped_req) is False


def test_new_hands_free_and_chart_control_actions_validate():
    action_types = [
        ("set_ai_schools", {"schools": ["harmonic"], "lookback": 200}),
        ("clear_drawings", {}),
        ("clear_ai_drawings", {}),
        ("undo_drawings", {}),
        ("create_alert", {"symbol": "btc", "price": 95000}),
        ("place_paper_order", {"symbol": "btc", "side": "buy", "qty": 0.01}),
        ("set_chart_type", {"chartType": "heikin-ashi"}),
        ("remove_indicator", {"defId": "rsi"}),
        ("clear_indicators", {}),
        ("set_layout", {"layout": "2x1"}),
        ("watchlist_add", {"symbol": "sol"}),
        ("watchlist_remove", {"symbol": "btc"}),
        ("chart_view_action", {"action": "screenshot"}),
        ("reset_paper_account", {}),
    ]
    sanitized = ai_chat._sanitize_actions(
        [{"type": t, "params": p} for t, p in action_types]
    )
    assert len(sanitized) == 6  # sanitized max cap is 6 per response

    # Verify symbol normalization on watchlist/alert/order individually
    for t, p in action_types:
        parsed = ai_chat._sanitize_actions([{"type": t, "params": p}])
        assert len(parsed) == 1
        assert parsed[0].type == t
        if p.get("symbol") == "btc":
            assert parsed[0].params["symbol"] == "BTCUSDT"
        if p.get("symbol") == "sol":
            assert parsed[0].params["symbol"] == "SOLUSDT"


def test_zero_bluff_and_active_script_in_prompts():
    req = ai_chat.AIChatRequest(
        message="عدّل السكربت وخلي EMA 50 بدل 21",
        locale="ar",
        route="/chart",
        symbol="BTCUSDT",
        timeframe="1h",
        chart_snapshot={
            "symbol": "BTCUSDT",
            "timeframe": "1h",
            "lastPrice": 90000,
            "requestedSchools": ["harmonic"],
            "schoolFindings": [
                {"school": "harmonic", "status": "no_pattern", "bias": "neutral", "confidence": 40, "structures": []}
            ],
        },
        active_script=ai_chat.ActiveScriptContext(
            title="My EMA",
            language="mersadscript",
            code='indicator "My EMA" overlay\nlet e = ema(close, 21)\ndraw e name "E" color sky',
        ),
    )
    sys_prompt = ai_chat._build_system_prompt(req, [], is_analysis=True, include_script_rules=True)
    usr_prompt = ai_chat._build_user_prompt(req, [])
    assert "no_pattern" in sys_prompt
    assert "ZERO-BLUFF" in sys_prompt
    assert "ACTIVE SCRIPT EDITING" in sys_prompt
    assert "ema(close, 21)" in usr_prompt


def test_arabic_phonetic_acronyms_and_live_combo_prompt():
    live_prompt = "الشارت باستخدام مدرسة الهارمونيك، مدرسة الاس ام سي معا، معا، وارسم التحليل على الشارت"
    res = ai_chat.detect_school_request(live_prompt)
    assert set(res["schools"]) == {"harmonic", "smc"}
    assert len(res["schools"]) == 2

    # Phonetic Arabic acronyms for smc, ict, mtf, sr
    assert "smc" in ai_chat.detect_school_request("حلل بمدرسة الاس ام سي")["schools"]
    assert "smc" in ai_chat.detect_school_request("حلل بإس إم سي")["schools"]
    assert "smc" in ai_chat.detect_school_request("سمارت مني وفجوة سعرية")["schools"]
    assert "ict" in ai_chat.detect_school_request("حلل بآي سي تي")["schools"]
    assert "ict" in ai_chat.detect_school_request("الاي سي تي")["schools"]
    assert "mtf" in ai_chat.detect_school_request("ام تي اف متعدد الفريمات")["schools"]
    assert "sr" in ai_chat.detect_school_request("اس ار الدعوم والمقاومات")["schools"]
    # Ensure equity ticker 2222.SR does NOT falsely match sr school
    assert ai_chat.detect_school_request("حلل أرامكو 2222.SR")["schools"] is None

    # Double-word stutter collapse ("معا، معا" -> "معا", "ساعة، ساعة" -> "ساعة")
    cleaned = ai_chat._clean_whisper_hallucinations(live_prompt)
    assert "معا، معا" not in cleaned
    assert "معا" in cleaned
    assert ai_chat._clean_whisper_hallucinations("افتح الذهب ساعة، ساعة") == "افتح الذهب ساعة"
    assert ai_chat._clean_whisper_hallucinations("حلل الشارت معاً، معاً") == "حلل الشارت معاً"

    # Arabic trading glossary prompt stays 100% pure Arabic script
    import re as _re
    assert not _re.search(r"[A-Za-z]", ai_chat.TRADING_WHISPER_PROMPT_AR)
    assert "إس إم سي" in ai_chat.TRADING_WHISPER_PROMPT_AR
    assert "آي سي تي" in ai_chat.TRADING_WHISPER_PROMPT_AR


def test_arabic_trading_phrasing_sanitizer_and_prompt_rules():
    assert ai_chat._sanitize_arabic_trading_phrasing("تحليل آخر 200 شريط على BTCUSDT") == "تحليل آخر 200 شمعة على BTCUSDT"
    assert ai_chat._sanitize_arabic_trading_phrasing("مقارنة 60 شريط مع 120 شريط") == "مقارنة 60 شمعة مع 120 شمعة"

    req = ai_chat.AIChatRequest(
        message="حلل BTCUSDT باستخدام مدرسة الهارمونيك ومدرسة الاس ام سي",
        locale="ar",
        route="/chart",
        symbol="BTCUSDT",
        timeframe="1h",
    )
    sys_prompt = ai_chat._build_system_prompt(req, [], is_analysis=True, include_script_rules=False)
    assert "200 شمعة" in sys_prompt
    assert "200 شريط" in sys_prompt
    assert "عند اختراق المقاومة" in sys_prompt
    assert "عند كسر الدعم" in sys_prompt
    assert "يعتبر المؤشر" in sys_prompt


@pytest.mark.asyncio
async def test_ai_chat_quant_context_grounding_and_single_language(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": (
            "بيانات المشتقات لـ BTCUSDT تظهر تمويلاً سالباً عند -0.012%، ومراكز الحيتان عند 1.85 "
            "بينما الفارق الأساسي غير متاح حالياً. "
            "السيناريو الصاعد: اختراق أعلى 96000. السيناريو الهابط: كسر أسفل 93500."
        ),
        "actions": [],
    })

    quant_ctx = {
        "symbol": "BTCUSDT",
        "timeframe": "1h",
        "direction": "long",
        "is_actionable": True,
        "expected_value_atr": 0.42,
        "ev_lcb": 0.11,
        "win_prob_long": 0.63,
        "win_prob_short": 0.37,
        "dominant_regime": "coil",
        "regime_probs": {"coil": 0.58, "trend": 0.22, "chop": 0.12, "squeeze_stress": 0.08},
        "top_drivers": [
            {"feature": "whale_retail_divergence", "z_score": 1.65, "contribution_atr": 0.18}
        ],
        "derivatives": {
            "open_interest_usd": 14200000000,
            "funding_rate": -0.00012,
            "basis_pct": None,  # MUST be omitted, never zero-filled!
            "top_positions_ls_ratio": 1.85,
            "global_ls_ratio": None,
            "exchange_source": "bybit",
        },
    }

    with patch("main.get_llm_provider", return_value=mock_provider):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "حلل BTCUSDT مع المشتقات",
                    "locale": "ar",
                    "route": "/chart",
                    "symbol": "BTCUSDT",
                    "timeframe": "1h",
                    "mode": "chart_followup",
                    "quant_context": quant_ctx,
                },
            )

    assert resp.status_code == 200
    sys_prompt, usr_prompt = mock_provider.generate.call_args.args[:2]
    assert "QUANT & DERIVATIVES GROUNDING" in sys_prompt
    assert "غير متاح" in sys_prompt
    assert "QUANT_CONTEXT:" in usr_prompt
    assert '"top_positions_ls_ratio":1.85' in usr_prompt
    # Null fields must be strictly omitted (never zero-filled)
    assert "basis_pct" not in usr_prompt
    assert "global_ls_ratio" not in usr_prompt

    data = resp.json()
    assert data["disclaimer"] == ai_chat.DEFAULT_DISCLAIMER_AR
    assert "QUANT_CONTEXT" not in data["reply"]
    assert "1.85" in data["reply"]


@pytest.mark.asyncio
async def test_ai_chat_direct_in_chat_derivatives_lookup_ar_and_en(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.side_effect = [
        json.dumps({
            "reply": "على SOLUSDT: نسبة كبار المراكز 1.72 مقابل 1.10 للحسابات العامة، والتمويل -0.008%، والفارق غير متاح.",
            "actions": [],
        }),
        json.dumps({
            "reply": "On BTCUSDT: Global L/S is 1.15, Top Positions L/S is 1.85, EV is +0.42 ATR, and basis is unavailable.",
            "actions": [],
        }),
    ]

    fake_engine = AsyncMock()
    fake_engine.analyze_symbol.return_value = {
        "coin": {
            "symbol": "SOLUSDT",
            "timeframe": "1h",
            "signal_state": {
                "direction": "long",
                "is_actionable": True,
                "dominant_regime": "coil",
            },
            "regime_probs": {"coil": 0.55, "trend": 0.25, "chop": 0.12, "squeeze_stress": 0.08},
            "quant": {
                "expected_value_atr": 0.42,
                "ev_lcb": 0.12,
                "win_prob_long": 0.62,
                "win_prob_short": 0.38,
                "expected_mfe_atr": 1.4,
                "expected_mae_atr": -0.5,
                "effective_neighbors": 38.5,
            },
            "top_drivers": [
                {
                    "feature": "whale_retail_divergence",
                    "label_ar": "تباعد الحيتان عن الأفراد",
                    "label_en": "Whale-Retail Divergence",
                    "z_score": 1.5,
                    "market_rank": 0.9,
                    "contribution_atr": 0.2,
                }
            ],
            "derivatives": {
                "open_interest_usd": 4500000000,
                "funding_rate": -0.00008,
                "basis_pct": None,
                "global_ls_ratio": 1.10,
                "top_accounts_ls_ratio": 1.40,
                "top_positions_ls_ratio": 1.72,
                "whale_retail_divergence": 0.447,
                "exchange_source": "bybit",
            },
        }
    }

    with (
        patch("screener_intelligence.get_screener_engine", return_value=fake_engine),
        patch("main.get_llm_provider", return_value=mock_provider),
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_ar = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "ما وضع الحيتان والتمويل والـ OI على SOLUSDT؟",
                    "locale": "ar",
                    "route": "/screener",
                },
            )
            r_en = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "what is the L/S ratio, basis, and EV on BTC?",
                    "locale": "en",
                    "route": "/chart",
                },
            )

    assert r_ar.status_code == 200
    assert fake_engine.analyze_symbol.await_count == 2
    assert fake_engine.analyze_symbol.call_args_list[0].kwargs["symbol"] == "SOLUSDT"
    assert fake_engine.analyze_symbol.call_args_list[1].kwargs["symbol"] == "BTCUSDT"

    # Must NOT force chart navigation handoff on pure in-chat derivatives queries
    assert r_ar.json()["actions"] == []
    assert r_ar.json()["disclaimer"] == ai_chat.DEFAULT_DISCLAIMER_AR
    ar_usr_prompt = mock_provider.generate.call_args_list[0].args[1]
    assert "SOLUSDT" in ar_usr_prompt
    assert '"top_positions_ls_ratio":1.72' in ar_usr_prompt
    assert "basis_pct" not in ar_usr_prompt

    assert r_en.status_code == 200
    assert r_en.json()["disclaimer"] == ai_chat.DEFAULT_DISCLAIMER_EN
    en_sys_prompt = mock_provider.generate.call_args_list[1].args[0]
    assert "unavailable" in en_sys_prompt


@pytest.mark.asyncio
async def test_ai_chat_direct_derivatives_lookup_timeout_graceful(auth_override):
    mock_provider = AsyncMock()
    mock_provider.name = "groq"
    mock_provider.generate.return_value = json.dumps({
        "reply": "تعذر جلب بيانات المشتقات حالياً، يرجى المحاولة بعد قليل.",
        "actions": [],
    })

    fake_engine = AsyncMock()
    fake_engine.analyze_symbol.side_effect = RuntimeError("upstream timeout")

    with (
        patch("screener_intelligence.get_screener_engine", return_value=fake_engine),
        patch("main.get_llm_provider", return_value=mock_provider),
    ):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chat",
                json={
                    "message": "ما وضع الحيتان والتمويل على SOLUSDT؟",
                    "locale": "ar",
                    "route": "/chart",
                },
            )

    assert resp.status_code == 200
    assert "QUANT_CONTEXT:" not in mock_provider.generate.call_args.args[1]
