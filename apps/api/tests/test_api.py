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
            "/api/v1/market/ohlcv?symbol=AAPL&interval=1h&asset_class=crypto"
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
