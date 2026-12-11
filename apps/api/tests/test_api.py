"""MersadX API Tests — Pytest + httpx"""

import json
from unittest.mock import patch, AsyncMock

import pytest
from fastapi import HTTPException
from httpx import ASGITransport, AsyncClient

from main import app, verify_supabase_jwt, get_llm_provider, GroqProvider
import market

# ── Fixtures ────────────────────────────────────────────────────────────────

@pytest.fixture
def auth_token():
    """Mock valid Supabase JWT payload."""
    return {"sub": "test-user-123", "email": "test@example.com"}


@pytest.fixture
def auth_override(auth_token):
    """Override the Supabase JWT dependency for protected routes."""
    app.dependency_overrides[verify_supabase_jwt] = lambda: auth_token
    yield auth_token
    app.dependency_overrides.pop(verify_supabase_jwt, None)


@pytest.fixture
def mock_llm():
    """Mock LLM provider that returns canned responses."""
    mock = AsyncMock(spec=GroqProvider)
    mock.generate.return_value = json.dumps({
        "bias": "bullish",
        "zones": [
            {
                "type": "OB",
                "label": "Bullish Order Block",
                "price_high": 95200,
                "price_low": 94800,
                "time_start": 1733000000000,
                "time_end": 1733057600000,
                "color": "#22c55e",
            }
        ],
        "summary_ar": "يظهر هيكل صاعد",
        "summary_en": "Bullish market structure",
    })
    return mock


# ── Health Tests ────────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_health():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert data["service"] == "mersadx-api"


@pytest.mark.asyncio
async def test_health_head():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.head("/health")
    assert resp.status_code == 200


@pytest.mark.asyncio
async def test_health_db():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/health-db")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"


# ── Auth / JWT Tests ────────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_jwt_rejection():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post("/api/v1/ai/chart-analyze", json={})
    assert resp.status_code == 401


@pytest.mark.asyncio
async def test_jwt_invalid():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/ai/chart-analyze",
            json={},
            headers={"Authorization": "Bearer invalid-token"},
        )
    assert resp.status_code == 401


# ── AI Chart Analyze Tests ─────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_chart_analyze(auth_override, mock_llm):
    with patch("main.get_llm_provider", return_value=mock_llm):
        candles = [
            {"timestamp": 1733000000000, "open": 95000, "high": 96200, "low": 94800, "close": 95900, "volume": 1240.5},
            {"timestamp": 1733057600000, "open": 95900, "high": 96500, "low": 95800, "close": 96300, "volume": 1300.0},
        ]
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={
                    "symbol": "BTCUSDT",
                    "timeframe": "4h",
                    "school": "smc",
                    "locale": "en",
                    "candles": candles,
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    data = resp.json()
    assert data["analysis_id"] is not None
    assert data["bias"] == "bullish"
    assert len(data["zones"]) == 1
    assert data["zones"][0]["type"] == "OB"
    assert data["quota_remaining"] == 9


# ── AI Generate Script Tests ────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_generate_script(auth_override, mock_llm):
    mock_llm.generate.return_value = json.dumps({
        "title": "EMA Crossover",
        "language": "mersadscript",
        "is_overlay": True,
        "source_code": 'indicator "EMA" overlay\ninput fast = 9\nlet a = ema(close, fast)\ndraw a name "EMA"',
        "explanation": "EMA crossover indicator",
    })

    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/generate-script",
                json={
                    "prompt": "EMA crossover indicator",
                    "target_language": "mersadscript",
                    "locale": "en",
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    data = resp.json()
    assert data["title"] == "EMA Crossover"
    assert data["language"] == "mersadscript"
    assert data["is_overlay"] is True
    assert "source_code" in data


# ── Quota Exceeded Test ─────────────────────────────────────────────────────

@pytest.mark.asyncio
async def test_quota_exceeded(auth_override):
    with patch("main.get_quota_remaining", return_value=0):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={
                    "symbol": "BTCUSDT",
                    "timeframe": "4h",
                    "candles": [],
                },
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 429


# ── Private Script Execution Test ──────────────────────────────────────────

@pytest.mark.asyncio
async def test_execute_private(auth_override):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/scripts/execute-private",
            json={
                "script_id": "test-script-123",
                "candles": [],
                "inputs": {},
            },
            headers={"Authorization": "Bearer fake-token"},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["series"] == []
    assert data["markers"] == []
    assert data["alerts"] == []


# ── Market Proxy Tests (Yahoo Finance, cached) ──────────────────────────────

def _fake_chart(payload_meta=None):
    async def _fake_get(client, path, params):
        return {
            "chart": {
                "result": [
                    {
                        "timestamp": [1700000000, 1700003600],
                        "indicators": {
                            "quote": [
                                {
                                    "open": [100.0, 101.0],
                                    "high": [102.0, 103.0],
                                    "low": [99.0, 100.0],
                                    "close": [101.0, 102.0],
                                    "volume": [1000.0, 2000.0],
                                }
                            ]
                        },
                        "meta": payload_meta or {"regularMarketPrice": 102.0},
                    }
                ]
            }
        }

    return _fake_get


@pytest.mark.asyncio
async def test_market_ohlcv(monkeypatch):
    market._cache.clear()
    monkeypatch.setattr(market, "_yahoo_get", _fake_chart())
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(
            "/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=us"
        )
    assert resp.status_code == 200
    data = resp.json()
    assert data["symbol"] == "AAPL"
    assert data["asset_class"] == "us"
    assert data["delayed"] is True
    assert len(data["candles"]) == 2
    assert data["candles"][0]["open"] == 100.0


@pytest.mark.asyncio
async def test_market_ohlcv_cache_hit(monkeypatch):
    market._cache.clear()
    calls = {"n": 0}

    async def _counting_get(client, path, params):
        calls["n"] += 1
        return (await _fake_chart()(client, path, params))

    monkeypatch.setattr(market, "_yahoo_get", _counting_get)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        await client.get("/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=us")
        await client.get("/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=us")
    assert calls["n"] == 1


@pytest.mark.asyncio
async def test_market_ohlcv_invalid_asset_class():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(
            "/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=invalid_class"
        )
    assert resp.status_code == 400


@pytest.mark.asyncio
async def test_market_quotes(monkeypatch):
    market._cache.clear()
    monkeypatch.setattr(
        market,
        "_yahoo_get",
        _fake_chart({"regularMarketPrice": 150.0, "chartPreviousClose": 145.0}),
    )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/market/quotes?asset_class=us")
    assert resp.status_code == 200
    data = resp.json()
    assert data["asset_class"] == "us"
    assert data["delayed"] is True
    assert len(data["quotes"]) == len(market.CURATED["us"])
    q = data["quotes"][0]
    assert q["symbol"] == "AAPL"
    assert q["price"] == 150.0
    assert round(q["change"], 2) == 5.0


@pytest.mark.asyncio
async def test_market_global_and_news(monkeypatch):
    market._cache.clear()

    async def _fake_json(_client, url):
        return {
            "data": {
                "market_cap_percentage": {"btc": 56.42, "eth": 12.18},
                "total_market_cap": {"usd": 3100000000000},
                "market_cap_change_percentage_24h_usd": 2.45,
                "active_cryptocurrencies": 14000,
            }
        }

    rss_xml = """<?xml version="1.0" encoding="UTF-8"?>
    <rss><channel><item>
      <title>Bitcoin holds key resistance level</title>
      <link>https://example.com/btc</link>
      <source>example.com</source>
      <pubDate>20261207T120000Z</pubDate>
    </item></channel></rss>"""

    class _FakeRssResp:
        status_code = 200
        text = rss_xml

    class _FakeRssClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, *args, **kwargs):
            return _FakeRssResp()

    monkeypatch.setattr(market, "_fetch_json_url", _fake_json)
    monkeypatch.setattr(market.httpx, "AsyncClient", _FakeRssClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        g_resp = await client.get("/api/v1/market/global")
        n_resp = await client.get("/api/v1/market/news?q=bitcoin")
    assert g_resp.status_code == 200
    assert g_resp.json()["btcDominance"] == 56.42
    assert g_resp.json()["totalMarketCapUsd"] == 3100000000000.0
    assert n_resp.status_code == 200
    assert len(n_resp.json()["articles"]) == 1
    assert n_resp.json()["articles"][0]["source"] == "example.com"


# ── Admin API Tests ─────────────────────────────────────────────────────────

@pytest.fixture
def admin_data(monkeypatch):
    """Patch the service-role Supabase helpers used by the admin router."""
    import admin

    async def _fake_get(path, params=None, prefer=None):
        if path.startswith("profiles"):
            if params and params.get("select", "").startswith("id,display_name"):
                return (
                    [
                        {
                            "id": "u1",
                            "display_name": "Admin",
                            "plan_tier": "pro",
                            "role": "admin",
                            "ai_daily_used": 3,
                            "created_at": "2026-01-01T00:00:00Z",
                        }
                    ],
                    1,
                )
            return (
                [
                    {"id": "u1", "plan_tier": "pro"},
                    {"id": "u2", "plan_tier": "free"},
                ],
                2,
            )
        if path.startswith("ai_analyses"):
            return ([{"id": "a1"}], 1)
        if path.startswith("scripts"):
            return ([{"id": "s1", "title": "EMA"}], 1)
        return ([], 0)

    async def _fake_patch(path, payload):
        return None

    async def _fake_delete(path):
        return None

    monkeypatch.setattr(admin, "_admin_get", _fake_get)
    monkeypatch.setattr(admin, "_admin_patch", _fake_patch)
    monkeypatch.setattr(admin, "_admin_delete", _fake_delete)
    return admin


@pytest.mark.asyncio
async def test_admin_requires_auth():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/admin/stats")
    assert resp.status_code == 401


def _fake_jwt(payload: dict) -> str:
    import base64

    header = base64.urlsafe_b64encode(json.dumps({"alg": "none"}).encode()).decode().rstrip("=")
    body = base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    return f"{header}.{body}.sig"


@pytest.mark.asyncio
async def test_admin_forbidden_for_non_admin(monkeypatch):
    import admin

    async def _non_admin_profile(user_id, access_token=None):
        return {"role": "user"}

    # Bypass real signature verification (no JWKS/secret configured in tests) so
    # this test isolates the role gate that produces 403.
    monkeypatch.setattr(admin, "verify_supabase_jwt", lambda authorization=None: {"sub": "user-1"})
    monkeypatch.setattr(admin, "fetch_profile", _non_admin_profile)
    token = _fake_jwt({"sub": "user-1"})
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get(
            "/api/v1/admin/stats", headers={"Authorization": f"Bearer {token}"}
        )
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_admin_stats_as_admin(admin_data):
    app.dependency_overrides[admin_data.require_admin] = lambda: {"sub": "admin-1"}
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.get("/api/v1/admin/stats")
    finally:
        app.dependency_overrides.pop(admin_data.require_admin, None)
    assert resp.status_code == 200
    data = resp.json()
    assert data["total_users"] == 2
    assert data["plan_breakdown"]["pro"] == 1
    assert data["ai_analyses_today"] == 1
    assert data["total_scripts"] == 1


@pytest.mark.asyncio
async def test_admin_users_and_update(admin_data):
    app.dependency_overrides[admin_data.require_admin] = lambda: {"sub": "admin-1"}
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            users = await client.get("/api/v1/admin/users?search=adm")
            assert users.status_code == 200
            assert users.json()["users"][0]["id"] == "u1"

            patch = await client.patch(
                "/api/v1/admin/users/u2",
                json={"plan_tier": "premium", "reset_ai_quota": True},
            )
            assert patch.status_code == 200
            assert patch.json()["ok"] is True

            bad = await client.patch(
                "/api/v1/admin/users/u2", json={"plan_tier": "gold"}
            )
            assert bad.status_code == 400
    finally:
        app.dependency_overrides.pop(admin_data.require_admin, None)


@pytest.mark.asyncio
async def test_admin_scripts_moderation(admin_data):
    app.dependency_overrides[admin_data.require_admin] = lambda: {"sub": "admin-1"}
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            listing = await client.get("/api/v1/admin/scripts")
            assert listing.status_code == 200
            assert listing.json()["scripts"][0]["id"] == "s1"

            deleted = await client.delete("/api/v1/admin/scripts/s1")
            assert deleted.status_code == 200
            assert deleted.json()["ok"] is True
    finally:
        app.dependency_overrides.pop(admin_data.require_admin, None)


# ── JWT Verification Tests (ES256 JWKS + HS256 fallback) ────────────────────

def test_verify_jwt_es256(monkeypatch):
    import main
    import jwt as pyjwt
    from cryptography.hazmat.primitives.asymmetric import ec

    key = ec.generate_private_key(ec.SECP256R1())
    token = pyjwt.encode({"sub": "u-es256"}, key, algorithm="ES256")

    class _FakeKey:
        pass

    fake_key = _FakeKey()
    fake_key.key = key.public_key()

    class _FakeClient:
        def get_signing_key_from_jwt(self, _tok):
            return fake_key

    monkeypatch.setattr(main, "_jwks_client", _FakeClient())
    payload = main.verify_supabase_jwt(f"Bearer {token}")
    assert payload["sub"] == "u-es256"


def test_verify_jwt_hs256_fallback(monkeypatch):
    import main
    import jwt as pyjwt

    monkeypatch.setattr(main, "_jwks_client", None)
    monkeypatch.setattr(main, "SUPABASE_JWT_SECRET", "top-secret")
    token = pyjwt.encode({"sub": "u-hs"}, "top-secret", algorithm="HS256")
    payload = main.verify_supabase_jwt(f"Bearer {token}")
    assert payload["sub"] == "u-hs"


def test_verify_jwt_rejects_garbage():
    import main

    with pytest.raises(HTTPException) as exc:
        main.verify_supabase_jwt("Bearer not-a-jwt")
    assert exc.value.status_code == 401


@pytest.mark.asyncio
async def test_cors_allows_production_frontend():
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.options(
            "/api/v1/ai/chart-analyze",
            headers={
                "Origin": "https://mersadx-platform.vercel.app",
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
    assert resp.status_code == 200
    assert resp.headers.get("access-control-allow-origin") == "https://mersadx-platform.vercel.app"


def test_premium_infinite_quota_does_not_overflow():
    import main

    rem = main.get_quota_remaining("u-prem", plan_tier="premium", profile={"ai_daily_used": 999})
    assert rem > 0
    assert main.get_daily_quota("premium") > 0


@pytest.mark.asyncio
async def test_execute_private_mersadscript_with_supabase_lookup(auth_override, monkeypatch):
    import main

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")

    async def _fake_fetch_script(script_id, access_token=None):
        return {
            "id": script_id,
            "owner_id": "test-user-123",
            "title": "SMA3",
            "language": "mersadscript",
            "source_code": 'indicator "SMA3" overlay\nlet a = sma(close, 2)\ndraw a name "SMA2" color blue',
            "is_public": False,
            "is_private_runtime": True,
        }

    monkeypatch.setattr(main, "fetch_script_record", _fake_fetch_script)
    candles = [
        {"timestamp": 1000, "open": 10, "high": 12, "low": 9, "close": 10, "volume": 100},
        {"timestamp": 2000, "open": 10, "high": 14, "low": 10, "close": 14, "volume": 200},
    ]
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/scripts/execute-private",
            json={"script_id": "priv-1", "candles": candles, "inputs": {}},
            headers={"Authorization": "Bearer fake-token"},
        )
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["series"]) == 1
    assert data["series"][0]["name"] == "SMA2"
    assert data["series"][0]["values"] == [None, 12.0]


@pytest.mark.asyncio
async def test_chart_analyze_passes_sampled_window_and_swings(auth_override, mock_llm):
    import main

    candles = [
        {"timestamp": 1733000000000 + i * 3600000, "open": 100 + i, "high": 105 + i, "low": 98 + i, "close": 102 + i, "volume": 500}
        for i in range(60)
    ]
    with patch("main.get_llm_provider", return_value=mock_llm):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/chart-analyze",
                json={"symbol": "BTCUSDT", "timeframe": "1h", "school": "smc", "locale": "en", "candles": candles},
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 200
    call_args = mock_llm.generate.call_args
    prompt_text = call_args.args[1]
    assert "Total bars analyzed: 60" in prompt_text
    assert str(candles[0]["timestamp"]) in prompt_text
    assert str(candles[-1]["timestamp"]) in prompt_text


@pytest.mark.asyncio
async def test_market_news_rss_parser(monkeypatch):
    market._cache.clear()
    rss_xml = """<?xml version="1.0" encoding="UTF-8"?>
    <rss><channel><item>
      <title>Bitcoin Rallies Above Key Level</title>
      <link>https://finance.yahoo.com/news/btc-rally</link>
      <source>Yahoo Finance</source>
      <pubDate>Mon, 07 Dec 2026 12:00:00 GMT</pubDate>
    </item></channel></rss>"""

    class _FakeResp:
        status_code = 200
        text = rss_xml

    class _FakeClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, *args, **kwargs):
            return _FakeResp()

    monkeypatch.setattr(market.httpx, "AsyncClient", _FakeClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/market/news?q=BTCUSDT")
    assert resp.status_code == 200
    data = resp.json()
    assert len(data["articles"]) == 1
    assert data["articles"][0]["title"] == "Bitcoin Rallies Above Key Level"


@pytest.mark.asyncio
async def test_market_fundamentals_and_dxy(monkeypatch):
    market._cache.clear()
    assert any(sym == "DX-Y.NYB" for sym, _, _ in market.CURATED["indices"])

    async def _fake_summary(_client, _path, _params):
        return {
            "quoteSummary": {
                "result": [
                    {
                        "price": {"longName": "Apple Inc.", "marketCap": {"raw": 3500000000000}},
                        "summaryDetail": {"trailingPE": {"raw": 32.4}},
                        "financialData": {"totalRevenue": {"raw": 391000000000}, "profitMargins": {"raw": 0.25}},
                        "defaultKeyStatistics": {"trailingEps": {"raw": 6.4}},
                        "calendarEvents": {"earnings": {"earningsDate": [{"fmt": "2026-01-30"}]}},
                    }
                ]
            }
        }

    monkeypatch.setattr(market, "_yahoo_get", _fake_summary)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/market/fundamentals?symbol=AAPL")
    assert resp.status_code == 200
    d = resp.json()
    assert d["symbol"] == "AAPL"
    assert d["trailingPE"] == 32.4
    assert d["nextEarningsDate"] == "2026-01-30"


@pytest.mark.asyncio
async def test_alert_webhook_blocks_private_hosts(auth_override):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_http = await client.post(
            "/api/v1/alerts/dispatch-webhook",
            json={"webhook_url": "http://example.com/hook", "symbol": "BTCUSDT", "price": 50000, "message": "hit"},
            headers={"Authorization": "Bearer fake-token"},
        )
        r_local = await client.post(
            "/api/v1/alerts/dispatch-webhook",
            json={"webhook_url": "https://127.0.0.1/hook", "symbol": "BTCUSDT", "price": 50000, "message": "hit"},
            headers={"Authorization": "Bearer fake-token"},
        )
    assert r_http.status_code == 400
    assert r_local.status_code == 400


@pytest.mark.asyncio
async def test_market_ms_timestamps_1y_ttl_and_quote_one(monkeypatch):
    market._cache.clear()
    monkeypatch.setattr(market, "_yahoo_get", _fake_chart({"regularMarketPrice": 215.5, "chartPreviousClose": 210.0}))
    assert market.cache_ttl("1Y") == 300
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_raw = await client.get("/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=us")
        r_yr = await client.get("/api/v1/market/ohlcv?symbol=AAPL&interval=1Y&asset_class=us")
        r_q1 = await client.get("/api/v1/market/quote-one?symbol=PLTR")
    assert r_raw.status_code == 200
    assert r_yr.status_code == 200
    assert r_q1.status_code == 200
    # All timestamps normalized to epoch milliseconds (> 1e12)
    assert r_raw.json()["candles"][0]["timestamp"] > 1_000_000_000_000
    assert r_yr.json()["candles"][0]["timestamp"] > 1_000_000_000_000
    q1 = r_q1.json()
    assert q1["symbol"] == "PLTR"
    assert q1["price"] == 215.5


@pytest.mark.asyncio
async def test_market_calendar_endpoint(monkeypatch):
    market._cache.clear()
    sample_events = [
        {"title": "US CPI y/y", "country": "USD", "date": "2026-12-10T13:30:00-05:00", "impact": "High", "forecast": "2.9%", "previous": "2.8%"},
        {"title": "Small Bond Auction", "country": "USD", "date": "2026-12-10T11:00:00-05:00", "impact": "Low"},
    ]

    class _CalResp:
        status_code = 200
        def json(self):
            return sample_events

    class _CalClient:
        def __init__(self, *args, **kwargs):
            pass
        async def __aenter__(self):
            return self
        async def __aexit__(self, *args):
            return False
        async def get(self, *args, **kwargs):
            return _CalResp()

    monkeypatch.setattr(market.httpx, "AsyncClient", _CalClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/api/v1/market/calendar")
    assert resp.status_code == 200
    evs = resp.json()["events"]
    assert len(evs) == 2
    assert evs[0]["titleEn"] == "US CPI y/y"
    assert evs[0]["impact"] == "high"
    assert evs[0]["dateMs"] > 1_000_000_000_000


def test_python_script_runner_phase4_parity():
    from script_runner import execute_mersadscript

    candles = [
        {"timestamp": (i + 1) * 60000, "open": 100.0 + i, "high": 102.0 + i, "low": 99.0 + i, "close": 101.0 + i * 2, "volume": 1000.0}
        for i in range(12)
    ]
    code = """
indicator "Runner Parity" overlay
let v = 0
if close >= 115 then
  v = 2
elif close >= 107 then
  v = 1
else
  v = 0
end
let mid = (high + low) / 2
let h = hma(close, 4)
draw v name "Regime" color blue width 2
draw mid name "Mid" color green width 1
draw h name "HMA" color orange width 1
"""
    res = execute_mersadscript(code, candles, {})
    assert [s["name"] for s in res["series"]] == ["Regime", "Mid", "HMA"]
    # Bar 0 close=101 -> 0; Bar 3 close=107 -> 1; Bar 7 close=115 -> 2
    assert res["series"][0]["values"][0] == 0.0
    assert res["series"][0]["values"][3] == 1.0
    assert res["series"][0]["values"][7] == 2.0
    assert res["series"][1]["values"][0] == pytest.approx((102.0 + 99.0) / 2.0)

    ar_code = """
مؤشر "عربي" overlay
متغير s = sma(close, 2)
اذا ليس خطا و close > close[1] ثم
  وسم تحت "▲" لون green
نهاية
ارسم s اسم "المتوسط" لون blue سمك 2
"""
    ar_res = execute_mersadscript(ar_code, candles, {})
    assert len(ar_res["series"]) == 1
    assert len(ar_res["markers"]) >= 1

    strat_code = """
/* Block comment check */
strategy "Cross Strategy" overlay
let threshold = min(105, 110) + round(sqrt(4))
plot(threshold, "Thresh", "#3b82f6", 2)
if close > threshold then
  buy
end
if close > 118 then
  close_pos
end
"""
    other_map = {
        "ETHUSDT": [
            {"timestamp": c["timestamp"], "open": c["open"], "high": c["high"], "low": c["low"], "close": c["close"] * 0.5, "volume": c["volume"]}
            for c in candles
        ]
    }
    strat_res = execute_mersadscript(strat_code, candles, {}, other_candles=other_map)
    assert strat_res["series"][0]["name"] == "Thresh"
    assert strat_res["series"][0]["values"][0] == pytest.approx(107.0)
    assert strat_res["strategy"]["totalTrades"] >= 1
    assert strat_res["strategy"]["winRate"] >= 0

    other_code = """
indicator "Other Parity" pane
let eth = other("ETHUSDT", "close")
let x = nz(na, 5)
draw eth + x name "EthPlus5" color green
"""
    other_res = execute_mersadscript(other_code, candles, {}, other_candles=other_map)
    assert other_res["series"][0]["values"][0] == pytest.approx(101.0 * 0.5 + 5.0)


def test_verify_jwt_rejects_anon_and_missing_sub(monkeypatch):
    import main
    import jwt as pyjwt

    monkeypatch.setattr(main, "_jwks_client", None)
    secret = "super-long-test-hmac-secret-at-least-32-bytes"
    monkeypatch.setattr(main, "SUPABASE_JWT_SECRET", secret)

    anon_tok = pyjwt.encode({"role": "anon", "ref": "proj"}, secret, algorithm="HS256")
    service_tok = pyjwt.encode({"sub": "u-1", "role": "service_role"}, secret, algorithm="HS256")
    no_sub_tok = pyjwt.encode({"role": "authenticated"}, secret, algorithm="HS256")

    for bad in (anon_tok, service_tok, no_sub_tok):
        with pytest.raises(HTTPException) as exc:
            main.verify_supabase_jwt(f"Bearer {bad}")
        assert exc.value.status_code == 401


@pytest.mark.asyncio
async def test_atomic_quota_reserve_and_refund_on_llm_error(auth_override, monkeypatch):
    import main

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    calls = []

    async def _fake_consume(uid):
        calls.append(("consume", uid))
        return (True, 8, "free")

    async def _fake_refund(uid):
        calls.append(("refund", uid))

    class _BoomProvider(GroqProvider):
        async def generate(self, system_prompt: str, user_prompt: str, temperature: float = 0.3) -> str:
            raise HTTPException(status_code=502, detail="Upstream LLM failed")

    monkeypatch.setattr(main, "consume_ai_quota_rpc", _fake_consume)
    monkeypatch.setattr(main, "refund_ai_quota_rpc", _fake_refund)

    with patch("main.get_llm_provider", return_value=_BoomProvider("k")):
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            resp = await client.post(
                "/api/v1/ai/generate-script",
                json={"prompt": "test", "target_language": "mersadscript", "locale": "en"},
                headers={"Authorization": "Bearer fake-token"},
            )
    assert resp.status_code == 502
    assert calls == [("consume", "test-user-123"), ("refund", "test-user-123")]


@pytest.mark.asyncio
async def test_alert_webhook_blocks_ipv4_mapped_and_multicast(auth_override):
    import main

    with pytest.raises(HTTPException) as exc_mapped:
        import ipaddress
        assert main._is_forbidden_ip(ipaddress.ip_address("::ffff:127.0.0.1")) is True
        assert main._is_forbidden_ip(ipaddress.ip_address("224.0.0.1")) is True
        assert main._is_forbidden_ip(ipaddress.ip_address("0.0.0.0")) is True
        raise HTTPException(status_code=400, detail="ok")
    assert exc_mapped.value.status_code == 400


@pytest.mark.asyncio
async def test_support_ticket_endpoint_and_admin_tickets_tab(monkeypatch):
    import main
    import admin as admin_mod

    main._SUPPORT_RATE_BUCKETS.clear()
    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    class _FakeResp:
        status_code = 201

        def json(self):
            return [{"id": "11111111-2222-3333-4444-555555555555"}]

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, *a, **kw):
            return _FakeResp()

    monkeypatch.setattr(main.httpx, "AsyncClient", _FakeClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        ok = await client.post(
            "/api/v1/support/tickets",
            json={
                "email": "guest@example.com",
                "category": "bug",
                "subject": "Guest ticket works",
                "message": "No RLS SELECT failure!",
            },
        )
    assert ok.status_code == 200
    assert ok.json()["ticket_id"] == "11111111"

    captured_params = {}

    async def _fake_admin_get(path, params=None, prefer=None):
        captured_params["path"] = path
        captured_params["params"] = params or {}
        if path == "support_tickets":
            return ([{"id": "t1", "user_id": "u2", "category": "plan_upgrade", "subject": "Pro", "message": "Pls", "status": "open", "created_at": "2026-01-01"}], 1)
        return ([], 0)

    patched = []

    async def _fake_admin_patch(path, payload):
        patched.append((path, payload))

    monkeypatch.setattr(admin_mod, "_admin_get", _fake_admin_get)
    monkeypatch.setattr(admin_mod, "_admin_patch", _fake_admin_patch)
    app.dependency_overrides[admin_mod.require_admin] = lambda: {"sub": "admin-1"}
    try:
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
            r_search = await client.get("/api/v1/admin/users?search=hamed")
            assert r_search.status_code == 200
            assert "id.ilike" not in str(captured_params.get("params"))

            r_tkt = await client.get("/api/v1/admin/tickets")
            assert r_tkt.status_code == 200
            assert r_tkt.json()["tickets"][0]["id"] == "t1"

            r_upg = await client.patch(
                "/api/v1/admin/tickets/t1",
                json={"grant_plan_tier": "pro"},
            )
            assert r_upg.status_code == 200
            assert ("profiles?id=eq.u2", {"plan_tier": "pro", "updated_at": patched[0][1]["updated_at"]}) in patched
    finally:
        app.dependency_overrides.pop(admin_mod.require_admin, None)


@pytest.mark.asyncio
async def test_market_global_fallback_and_fundamentals_sec_fallback(monkeypatch):
    market._cache.clear()
    market._stale_global_payload = None

    async def _fail_cg_then_paprika(_client, url):
        if "coingecko.com" in url:
            raise HTTPException(status_code=502, detail="Upstream HTTP 429")
        return {
            "bitcoin_dominance_percentage": 58.12,
            "ethereum_dominance_percentage": 11.5,
            "market_cap_usd": 3200000000000,
            "market_cap_change_24h": 1.8,
            "cryptocurrencies_number": 9500,
        }

    monkeypatch.setattr(market, "_fetch_json_url", _fail_cg_then_paprika)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        g_resp = await client.get("/api/v1/market/global")
    assert g_resp.status_code == 200
    assert g_resp.json()["btcDominance"] == 58.12

    market._cache.clear()

    async def _yahoo_401_then_chart(_client, path, _params):
        if "quoteSummary" in path:
            raise HTTPException(status_code=502, detail="Yahoo Finance error (401)")
        return {"chart": {"result": [{"meta": {"regularMarketPrice": 200.0}}]}}

    async def _fake_sec(_client, clean):
        return {
            "symbol": clean,
            "name": "Apple Inc.",
            "marketCap": None,
            "trailingPE": None,
            "forwardPE": None,
            "dividendYield": None,
            "totalRevenue": 400000000000.0,
            "profitMargins": 0.25,
            "trailingEps": 5.0,
            "sharesOutstanding": 15000000000.0,
            "nextEarningsDate": None,
            "source": "sec_edgar",
        }

    monkeypatch.setattr(market, "_yahoo_get", _yahoo_401_then_chart)
    monkeypatch.setattr(market, "_get_yahoo_crumb", AsyncMock(return_value=None))
    monkeypatch.setattr(market, "_fetch_sec_fundamentals", _fake_sec)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        f_resp = await client.get("/api/v1/market/fundamentals?symbol=AAPL")
    assert f_resp.status_code == 200
    fd = f_resp.json()
    assert fd["source"] == "sec_edgar"
    assert fd["trailingPE"] == 40.0
    assert fd["marketCap"] == 3000000000000


@pytest.mark.asyncio
async def test_crypto_indices_and_python_other_backward_alignment(monkeypatch):
    market._cache.clear()
    from script_runner import execute_mersadscript

    # Backward-only as-of alignment in script_runner.py
    candles = [
        {"timestamp": 60_000, "open": 10, "high": 11, "low": 9, "close": 10, "volume": 100},
        {"timestamp": 120_000, "open": 11, "high": 12, "low": 10, "close": 11, "volume": 100},
        {"timestamp": 180_000, "open": 12, "high": 13, "low": 11, "close": 12, "volume": 100},
    ]
    other_bars = [
        {"timestamp": 120_000, "open": 50, "high": 51, "low": 49, "close": 50, "volume": 10},
    ]
    res = execute_mersadscript(
        'indicator "B" overlay\nlet o = other("ETHUSDT", "close")\ndraw o name "O"',
        candles,
        {},
        other_candles={"ETHUSDT": other_bars},
    )
    assert res["series"][0]["values"] == [None, 50.0, 50.0]

    # /api/v1/market/crypto-indices BTC.D + TOTAL
    monkeypatch.setattr(
        market,
        "fetch_global_crypto",
        AsyncMock(return_value={"btcDominance": 58.0, "ethDominance": 12.0, "totalMarketCapUsd": 3_000_000_000_000.0}),
    )

    class _FakeResp:
        def __init__(self, base):
            self.status_code = 200
            self._base = base

        def json(self):
            return [
                [1733000000000, str(self._base), str(self._base + 5), str(self._base - 5), str(self._base + 1), "100"],
                [1733086400000, str(self._base + 1), str(self._base + 6), str(self._base - 4), str(self._base + 2), "110"],
            ]

    class _FakeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, _url, params=None):
            sym = (params or {}).get("symbol", "")
            base = 90000.0 if sym == "BTCUSDT" else 3000.0 if sym == "ETHUSDT" else 200.0
            return _FakeResp(base)

    monkeypatch.setattr(market.httpx, "AsyncClient", _FakeClient)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_btcd = await client.get("/api/v1/market/crypto-indices?symbol=BTC.D&interval=1d")
        r_tot = await client.get("/api/v1/market/ohlcv?symbol=TOTAL&interval=1d&asset_class=indices")
    assert r_btcd.status_code == 200
    assert r_tot.status_code == 200
    assert r_btcd.json()["source"] == "crypto_indices"
    assert r_btcd.json()["candles"][-1]["close"] == pytest.approx(58.0, abs=0.5)
    assert r_tot.json()["candles"][-1]["close"] == pytest.approx(3000.0, abs=10.0)


@pytest.mark.asyncio
async def test_health_metrics_alerts_worker_and_script_tool_parity(monkeypatch):
    import main
    import alerts_worker
    from script_runner import execute_mersadscript

    # 1. /health-metrics endpoint exposes request/error metrics
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        hm = await client.get("/health-metrics")
    assert hm.status_code == 200
    hm_data = hm.json()
    assert hm_data["status"] == "ok"
    assert hm_data["requests_total"] >= 1

    # 2. Python parity: tool + paint + table
    candles = [
        {"timestamp": 60_000, "open": 99, "high": 102, "low": 98, "close": 100, "volume": 100},
        {"timestamp": 120_000, "open": 100, "high": 107, "low": 99, "close": 106, "volume": 120},
    ]
    res = execute_mersadscript(
        'tool "Py Tool" overlay\nif close > 103 then\n paint green\nelse\n paint red\nend\ntable "LastClose" close color yellow',
        candles,
        {},
    )
    assert [p["color"] for p in res["paintBars"]] == ["#ef4444", "#22c55e"]
    assert res["tables"][0]["name"] == "LastClose"

    # 3. Alert evaluation cron endpoint rejects unauthorized & executes compound rules + Telegram + webhook
    monkeypatch.setenv("CRON_SECRET", "top-cron-secret")
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        unauth = await client.post("/api/v1/alerts/evaluate-due", headers={"X-Cron-Secret": "wrong"})
    assert unauth.status_code == 401

    assert alerts_worker.interpolate_alert_template("Hit {{ticker}} at {{close}}", "BTCUSDT", 96123.5, "price_above") == "Hit BTCUSDT at 96123.5"

    compound_alert = {
        "condition_type": "price_above",
        "target_value": 90000,
        "rules_json": {
            "mode": "all",
            "rules": [
                {"condition_type": "price_above", "target_value": 104.0},
                {"condition_type": "change_above", "target_value": 5.0},
            ],
        },
    }
    assert alerts_worker.evaluate_alert_record(compound_alert, candles) is True

    monkeypatch.setattr(main, "SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setattr(main, "SUPABASE_SERVICE_ROLE_KEY", "srv-secret")

    sent_tg = []

    async def _fake_tg(chat_id: str, text: str):
        sent_tg.append((chat_id, text))
        return True, None

    monkeypatch.setattr(alerts_worker, "send_telegram_alert", _fake_tg)
    monkeypatch.setattr(
        alerts_worker,
        "fetch_symbol_candles",
        AsyncMock(return_value=candles),
    )

    logged_payloads = []

    class _MockResp:
        def __init__(self, status_code, payload=None):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class _MockClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            if url.endswith("/alerts"):
                return _MockResp(
                    200,
                    [
                        {
                            "id": "al-1",
                            "user_id": "u-1",
                            "symbol": "BTCUSDT",
                            "timeframe": "1h",
                            "condition_type": "price_above",
                            "target_value": 105.0,
                            "repeat": False,
                            "webhook_url": "https://hooks.example.com/alert",
                            "message": "Breakout {{ticker}} {{close}}",
                        }
                    ],
                )
            if url.endswith("/profiles"):
                return _MockResp(200, [{"id": "u-1", "telegram_chat_id": "777888"}])
            return _MockResp(200, [])

        async def patch(self, url, headers=None, params=None, json=None):
            return _MockResp(200, [])

        async def post(self, url, headers=None, json=None):
            logged_payloads.append(json)
            return _MockResp(201, [])

    monkeypatch.setattr(alerts_worker.httpx, "AsyncClient", _MockClient)
    monkeypatch.setattr(
        main,
        "_send_ssrf_safe_webhook",
        AsyncMock(return_value={"ok": True, "status": 200}),
    )

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        ev = await client.post("/api/v1/alerts/evaluate-due", headers={"X-Cron-Secret": "top-cron-secret"})
    assert ev.status_code == 200
    ev_data = ev.json()
    assert ev_data["evaluated"] == 1
    assert ev_data["triggered"] == 1
    assert sent_tg == [("777888", "MersadX Alert · BTCUSDT\nBreakout BTCUSDT 106")]
    assert logged_payloads[0]["delivery_status"] == "sent"
    assert "telegram" in logged_payloads[0]["delivery_channel"]


@pytest.mark.asyncio
async def test_keyless_multi_exchange_crypto_search_and_ohlcv(monkeypatch):
    import crypto_providers

    market._cache.clear()

    class _Resp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class _MockExchangeClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, params=None):
            sym = (params or {}).get("symbol") or (params or {}).get("instId") or (params or {}).get("currency_pair") or ""
            # 1) Ticker catalogs for /search
            if url == "https://data-api.binance.vision/api/v3/ticker/24hr":
                return _Resp(200, [{"symbol": "BTCUSDC", "lastPrice": "95000", "priceChangePercent": "1.2", "quoteVolume": "500000000"}])
            if url == "https://api.mexc.com/api/v3/ticker/24hr" and sym == "KASUSDT":
                return _Resp(200, {"symbol": "KASUSDT", "lastPrice": "0.149", "priceChange": "0.009", "priceChangePercent": "6.43", "highPrice": "0.151", "lowPrice": "0.139", "volume": "260000"})
            if url == "https://api.mexc.com/api/v3/ticker/24hr":
                return _Resp(200, [{"symbol": "KASUSDT", "lastPrice": "0.145", "priceChangePercent": "4.8", "quoteVolume": "82000000"}])
            if url == "https://api.bybit.com/v5/market/tickers":
                return _Resp(200, {"retCode": 0, "result": {"list": [{"symbol": "HYPEUSDT", "lastPrice": "24.5", "price24hPcnt": "0.08", "turnover24h": "120000000"}]}})
            if url == "https://www.okx.com/api/v5/market/tickers":
                return _Resp(200, {"code": "0", "data": [{"instId": "PI-USDT", "last": "1.82", "open24h": "1.70", "volCcy24h": "60000000"}]})
            if url == "https://api.gateio.ws/api/v4/spot/tickers":
                return _Resp(200, [{"currency_pair": "BRETT_USDT", "last": "0.095", "change_percentage": "6.5", "quote_volume": "25000000"}])
            if url == "https://fapi.binance.com/fapi/v1/ticker/24hr":
                return _Resp(200, [])
            if url == "https://contract.mexc.com/api/v1/contract/ticker":
                return _Resp(200, {"success": True, "data": []})

            # 2) OHLCV waterfall for unprefixed KASUSDT (Binance empty -> MEXC Spot hits!)
            if url == "https://data-api.binance.vision/api/v3/klines":
                if sym in ("BTCUSDT", "ETHUSDT", "SOLUSDT", "BNBUSDT"):
                    px = 95000.0 if sym == "BTCUSDT" else 3200.0
                    return _Resp(200, [
                        [1733000000000, str(px), str(px + 10), str(px - 10), str(px + 2), "100"],
                        [1733086400000, str(px + 2), str(px + 12), str(px - 8), str(px + 5), "120"],
                    ])
                return _Resp(400, {"code": -1121, "msg": "Invalid symbol"})
            if url == "https://fapi.binance.com/fapi/v1/klines":
                return _Resp(400, {"code": -1121})
            if url == "https://api.mexc.com/api/v3/klines" and sym == "KASUSDT":
                assert (params or {}).get("interval") == "60m"
                return _Resp(200, [
                    [1733000000000, "0.140", "0.148", "0.139", "0.145", "120000"],
                    [1733003600000, "0.145", "0.151", "0.144", "0.149", "140000"],
                ])
            if url == "https://contract.mexc.com/api/v1/contract/kline/KAS_USDT":
                return _Resp(200, {
                    "success": True,
                    "data": {
                        "time": [1733000000, 1733003600],
                        "open": [0.14, 0.145],
                        "high": [0.148, 0.151],
                        "low": [0.139, 0.144],
                        "close": [0.145, 0.149],
                        "vol": [1000, 2000],
                    },
                })
            if url == "https://api.bybit.com/v5/market/kline" and sym == "HYPEUSDT":
                return _Resp(200, {
                    "retCode": 0,
                    "result": {
                        "list": [
                            [1733003600000, "24.0", "25.0", "23.8", "24.5", "5000"],
                            [1733000000000, "23.2", "24.1", "23.0", "24.0", "4500"],
                        ]
                    },
                })
            if url == "https://api.gateio.ws/api/v4/spot/candlesticks" and sym == "BRETT_USDT":
                # Gate row order: [t_sec, quote_vol, close, high, low, open, base_vol]
                return _Resp(200, [
                    ["1733000000", "50000", "0.095", "0.099", "0.088", "0.090", "520000"],
                ])
            return _Resp(404, {})

    monkeypatch.setattr(crypto_providers.httpx, "AsyncClient", _MockExchangeClient)
    monkeypatch.setattr(market.httpx, "AsyncClient", _MockExchangeClient)
    monkeypatch.setattr(market, "_yahoo_get", AsyncMock(return_value={"quotes": []}))

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Dominance search includes BTC.D right alongside BTC pairs
        s_btc = await client.get("/api/v1/market/search?q=BTC&kind=all")
        s_kas = await client.get("/api/v1/market/search?q=KAS&kind=crypto")
        ohlcv_kas = await client.get("/api/v1/market/ohlcv?symbol=KASUSDT&interval=1h&asset_class=crypto")
        ohlcv_mexcf = await client.get("/api/v1/market/ohlcv?symbol=MEXCF:KAS_USDT&interval=1h&asset_class=crypto")
        ohlcv_bybit = await client.get("/api/v1/market/ohlcv?symbol=BYBIT:HYPEUSDT&interval=1h&asset_class=crypto")
        ohlcv_gate = await client.get("/api/v1/market/ohlcv?symbol=GATE:BRETT_USDT&interval=1h&asset_class=crypto")
        q_kas = await client.get("/api/v1/market/quote-one?symbol=MEXC:KASUSDT")

    assert s_btc.status_code == 200
    assert any(r["symbol"] == "BTC.D" for r in s_btc.json()["results"])
    assert any(r["symbol"] == "BTCUSDC" for r in s_btc.json()["results"])
    assert s_kas.status_code == 200
    assert any(r["symbol"] == "MEXC:KASUSDT" and r["delayed"] is False for r in s_kas.json()["results"])

    assert ohlcv_kas.status_code == 200
    assert ohlcv_kas.json()["source"] == "mexc_spot"
    assert ohlcv_kas.json()["delayed"] is False
    assert ohlcv_kas.json()["candles"][-1]["close"] == 0.149

    assert ohlcv_mexcf.status_code == 200
    assert ohlcv_mexcf.json()["source"] == "mexc_futures"
    assert ohlcv_mexcf.json()["candles"][0]["timestamp"] == 1733000000000

    assert ohlcv_bybit.status_code == 200
    assert ohlcv_bybit.json()["source"] == "bybit_spot"
    assert ohlcv_bybit.json()["candles"][0]["timestamp"] == 1733000000000
    assert ohlcv_bybit.json()["candles"][1]["timestamp"] == 1733003600000

    assert ohlcv_gate.status_code == 200
    assert ohlcv_gate.json()["candles"][0]["open"] == 0.090
    assert ohlcv_gate.json()["candles"][0]["close"] == 0.095

    assert q_kas.status_code == 200
    assert q_kas.json()["price"] == 0.149
    assert q_kas.json()["delayed"] is False

    # 3) Crypto indices quotes + OTHERS / OTHERS.D
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        r_oth = await client.get("/api/v1/market/crypto-indices?symbol=OTHERS.D&interval=1d")
        r_iq = await client.get("/api/v1/market/crypto-indices/quotes")
    assert r_oth.status_code == 200
    assert r_oth.json()["symbol"] == "OTHERS.D"
    assert r_oth.json()["delayed"] is False
    assert r_iq.status_code == 200
    assert r_iq.json()["delayed"] is False
    assert len(r_iq.json()["quotes"]) == 8


@pytest.mark.asyncio
async def test_python_mersadscript_v2_features_and_execute_private_outputs(auth_override, monkeypatch):
    from script_runner import execute_mersadscript
    import main

    candles = [
        {
            "timestamp": 1733000000000 + i * 3600_000,
            "open": 100.0 + i * 0.5,
            "high": 103.0 + i * 0.6,
            "low": 98.5 + i * 0.4,
            "close": 101.0 + i * 0.7,
            "volume": 1000.0 + i * 10,
        }
        for i in range(40)
    ]
    script_code = """
# MersadScript v2 comprehensive backend check
expert "MersadScript Parity Expert" overlay
info credit "MersadX QA"
option capital 5000
option fee 0.05
option size 50

keep hits = 0
fn mid_px(a, b) = (a + b) / 2
let (m_line, m_sig, m_hist) = macd(close, 6, 12, 5)
let merc = planet("mercury")
let r_merc = retrograde("mercury")
let h4 = htf("close", 240, 0)

let acc = 0
repeat 3
  acc = acc + 1
end

if close > ema(close, 5) and bar >= 3 then
  hits := hits + 1
  buy
  stop low - 1.0
  target close + 4.0
end

draw m_hist name "Hist" as columns color #6fa8ff
draw mid_px(high, low) name "MidDots" as dots color mint
level 110 name "Pivot" color gold dashed

if last then
  new_line(bar - 5, low[5], bar, close, sky, 2, "solid", "none")
  new_circle(bar - 4, low[4], bar, high, rose)
  new_box(bar - 3, low, bar + 2, high, gold)
  new_label(bar, high, "N=" + to_text(hits), sky, "above", white, "small")
end

let p = new_panel("top_right", "small")
cell_in(p, 0, 0, "Hits", gray)
cell_in(p, 0, 1, to_text(hits), mint, null, "right", "small", true)
"""
    res = execute_mersadscript(script_code, candles, {})
    assert res["info"]["credit"] == "MersadX QA"
    assert [s["drawStyle"] for s in res["series"]] == ["columns", "dots"]
    assert res["levels"][0]["value"] == 110.0
    assert [d["type"] for d in res["drawings"]] == ["line", "circle", "box", "label"]
    assert res["panels"][0]["where"] == "top_right"
    assert res["panels"][0]["cells"][1]["text"] != ""
    assert res["strategy"]["totalTrades"] >= 1

    monkeypatch.setattr(main, "SUPABASE_URL", "https://mock.supabase.co")
    monkeypatch.setattr(
        main,
        "fetch_script_record",
        AsyncMock(
            return_value={
                "id": "priv-script-1",
                "owner_id": "test-user-123",
                "is_public": False,
                "language": "mersadscript",
                "source_code": script_code,
            }
        ),
    )
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.post(
            "/api/v1/scripts/execute-private",
            json={"script_id": "priv-script-1", "candles": candles, "inputs": {}},
            headers={"Authorization": "Bearer fake-token"},
        )
    assert resp.status_code == 200
    body = resp.json()
    assert len(body["levels"]) == 1
    assert len(body["drawings"]) == 4
    assert len(body["panels"]) == 1
    assert body["info"]["credit"] == "MersadX QA"


@pytest.mark.asyncio
async def test_alerts_worker_watchlists_sloped_drawing_and_email_push(monkeypatch):
    import alerts_worker

    # 1. Sloped drawing interpolation: from (t=1000, v=100) to (t=2000, v=110) => at t=3000 target=120
    sloped_pts = [{"timestamp": 1000, "value": 100.0}, {"timestamp": 2000, "value": 110.0}]
    bars = [
        {"timestamp": 2000, "open": 108, "high": 111, "low": 107, "close": 110, "volume": 10},
        {"timestamp": 3000, "open": 111, "high": 122, "low": 110, "close": 120.02, "volume": 12},
    ]
    assert alerts_worker.evaluate_single_rule(
        "drawing_touch", 50.0, bars, drawing_points=sloped_pts
    ) is True

    # 2. Verify run_due_alerts_cycle queries user_preferences (not watchlists) + delivers Resend email
    seen_rest_paths = []
    sent_emails = []

    async def _fake_fetch_candles(sym, tf="1h", limit=120):
        return [
            {"timestamp": 1733000000000, "open": 0.14, "high": 0.15, "low": 0.13, "close": 0.145, "volume": 100},
            {"timestamp": 1733003600000, "open": 0.145, "high": 0.16, "low": 0.14, "close": 0.155, "volume": 120},
        ]

    class _Resp:
        def __init__(self, status_code, payload):
            self.status_code = status_code
            self._payload = payload

        def json(self):
            return self._payload

    class _MockSupaClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def get(self, url, headers=None, params=None):
            seen_rest_paths.append(url)
            if url.endswith("/alerts"):
                return _Resp(
                    200,
                    [
                        {
                            "id": "al-1",
                            "user_id": "u-1",
                            "symbol": "BTCUSDT",
                            "timeframe": "1h",
                            "condition_type": "price_above",
                            "target_value": 0.15,
                            "watchlist_wide": True,
                            "repeat": False,
                            "message": "Hit {{ticker}} {{close}}",
                        }
                    ],
                )
            if url.endswith("/profiles"):
                return _Resp(
                    200,
                    [{"id": "u-1", "telegram_chat_id": None, "push_subscription_json": None, "notification_email": "trader@mersadx.app"}],
                )
            if url.endswith("/user_preferences"):
                return _Resp(200, [{"user_id": "u-1", "watchlists_json": [{"id": "w1", "symbols": ["MEXC:KASUSDT"]}]}])
            if url.endswith("/workspaces"):
                return _Resp(200, [])
            return _Resp(200, [])

        async def patch(self, *a, **kw):
            return _Resp(204, None)

        async def post(self, *a, **kw):
            return _Resp(201, kw.get("json"))

    async def _fake_email(to_addr, subj, text):
        sent_emails.append((to_addr, subj, text))
        return True, None

    monkeypatch.setenv("RESEND_API_KEY", "test-resend-key")
    monkeypatch.setattr(alerts_worker, "fetch_symbol_candles", _fake_fetch_candles)
    monkeypatch.setattr(alerts_worker.httpx, "AsyncClient", _MockSupaClient)
    monkeypatch.setattr(alerts_worker, "send_resend_email", _fake_email)

    summary = await alerts_worker.run_due_alerts_cycle(
        "https://mock.supabase.co",
        "srv-key",
        AsyncMock(return_value={"ok": True, "status": 200}),
    )
    assert summary["triggered"] == 1
    assert not any(p.endswith("/watchlists") for p in seen_rest_paths)
    assert any(p.endswith("/user_preferences") for p in seen_rest_paths)
    assert len(sent_emails) == 1 and sent_emails[0][0] == "trader@mersadx.app"
    assert "MEXC:KASUSDT" in sent_emails[0][2]


@pytest.mark.asyncio
async def test_migrator_baselines_legacy_and_runs_pending_sql(monkeypatch):
    import migrator

    assert migrator.resolve_supabase_project_ref("https://abcxyz.supabase.co", "") == "abcxyz"
    assert migrator.resolve_supabase_project_ref("https://abcxyz.supabase.co", "manualref") == "manualref"

    executed_sql = []
    recorded_versions = set()

    async def _fake_exec(sql: str):
        executed_sql.append(sql)
        if "select version from public._mersadx_schema_migrations" in sql:
            return [{"version": v} for v in sorted(recorded_versions)]
        if "as ok" in sql:
            return [{"ok": True}]
        if "insert into public._mersadx_schema_migrations" in sql:
            import re
            m = re.search(r"values \('([^']+)'\)", sql)
            if m:
                recorded_versions.add(m.group(1))
        return []

    mig_dir = migrator.find_migrations_dir()
    assert mig_dir is not None
    res1 = await migrator.apply_pending_migrations(mig_dir, exec_fn=_fake_exec)
    assert res1["ok"] is True
    assert "20261212000009_sync_and_alerts_fixes.sql" in res1["applied"]
    assert "20261201000001_init.sql" in res1["baselined"]

    # Second run is a clean idempotent no-op
    res2 = await migrator.apply_pending_migrations(mig_dir, exec_fn=_fake_exec)
    assert res2["ok"] is True
    assert res2["applied"] == []

    # Verify Management API SQL runner posts expected query & bearer auth
    posted = []

    class _MockMgmtClient:
        def __init__(self, *a, **kw):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *a):
            return False

        async def post(self, url, headers=None, json=None):
            posted.append((url, headers, json))
            class _R:
                status_code = 200
                text = "[]"
                def json(self):
                    return [{"ok": True}]
            return _R()

    monkeypatch.setattr(migrator.httpx, "AsyncClient", _MockMgmtClient)
    out = await migrator._exec_management_sql("projref", "sbp_tok", "select 1;")
    assert out == [{"ok": True}]
    assert posted[0][0] == "https://api.supabase.com/v1/projects/projref/database/query"
    assert posted[0][1]["Authorization"] == "Bearer sbp_tok"


def test_python_mersadscript_parity_edge_cases():
    from script_runner import execute_mersadscript

    candles = [
        {
            "timestamp": 1733000000000 + i * 3600_000,
            "open": 100.0 + i,
            "high": 104.0 + i * 1.1,
            "low": 98.0 + i * 0.9,
            "close": 101.0 + i * 1.05,
            "volume": 500.0 + i * 25,
        }
        for i in range(600)
    ]

    src = """
indicator "Parity Edge Checks" overlay
option scale = "main"
input mode = "سريع" "Mode" options "Fast · سريع|Slow · بطيء"
input period = 14 "Period" 2..100

let p_val = pi
let big_n = 1_000 + 2e2
let flag = yes
let off = no
let ar_ok = نعم
let none_eq = (none == none)
let none_ne = (none != 5)
let is_fast = (mode == "Fast")

let (adx_v, pdi, mdi) = adx(14)
let cci_v = cci(20)
let mfi_v = mfi(14)

let sum_range = 0
repeat i from 3 to 1
  sum_range = sum_range + i
end

let zero_runs = 0
repeat 0
  zero_runs = zero_runs + 1
end

if flag and not off and ar_ok then big_n = big_n + sum_range + zero_runs

mark below "▲" color mint

let lbl_ids = list()
if last then
  let id1 = new_label(bar - 2, low, "Tmp", sky, "below", white, "small")
  push(lbl_ids, id1)
  erase(lbl_ids)
  let id2 = new_label(bar, high, "Keep", gold, "above", ink, "small")
  restyle(id2, 3, "dashed", "right", "large")
  panel_frame(0, "#222222", 2, "#555555")
  cell(0, 0, to_text(is_fast), mint)
  alert "Mode={is_fast} Big={big_n} At={time}"
end

draw adx_v name "ADX" color sky
draw cci_v name "CCI" color gold
draw mfi_v name "MFI" color mint
draw (none_eq or none_ne) ? 1 : 0 name "NoneCmp" color rose
draw p_val name "Pi" color purple
"""
    res = execute_mersadscript(src, candles[:600], {})
    # MAX_MARKS = 500 cap from 600 bars
    assert len(res["markers"]) == 500
    # none comparisons always evaluate to False -> 0
    assert res["series"][3]["values"][-1] == 0
    # pi constant
    assert res["series"][4]["values"][-1] == pytest.approx(3.14159265, abs=1e-5)
    # ADX, CCI, MFI produce finite values on later bars
    assert res["series"][0]["values"][-1] is not None
    assert res["series"][1]["values"][-1] is not None
    assert res["series"][2]["values"][-1] is not None
    # erase(list) deleted id1, kept id2 with size="large"
    assert len(res["drawings"]) == 1
    assert res["drawings"][0]["size"] == "large"
    # panel_frame 4-arg border + bilingual choice equality
    assert res["panels"][0]["border"]["color"] == "#555555"
    assert res["panels"][0]["cells"][0]["text"] == "true"
    # Alert variable & {time} interpolation + repeat i from 3 to 1 (6) + repeat 0 (0) => 1206
    assert len(res["alerts"]) == 1
    assert "Big=1206" in res["alerts"][0]["message"]
    assert "{time}" not in res["alerts"][0]["message"]


